import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { CreateUserDto, UpdateUserDto } from "./users.dto";

interface UserBranchRef {
  branch: { id: string; name: string; code: string; city: string };
}

interface UserRecord {
  id: string;
  name: string;
  username: string;
  role: string;
  allBranches: boolean;
  isActive: boolean;
  pinHash: string | null;
  createdAt: Date;
  branches?: UserBranchRef[];
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private toPublic(user: UserRecord) {
    return {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      allBranches: user.allBranches,
      branches: (user.branches ?? []).map((b) => b.branch),
      isActive: user.isActive,
      hasPin: Boolean(user.pinHash),
      createdAt: user.createdAt,
    };
  }

  private async validateBranchIds(
    tenantId: string,
    branchIds: string[],
  ): Promise<string[]> {
    const unique = Array.from(new Set(branchIds));
    if (unique.length === 0) return [];
    const found = await this.prisma.branch.findMany({
      where: { tenantId, id: { in: unique } },
      select: { id: true },
    });
    if (found.length !== unique.length) {
      throw new BadRequestException("Una o más sedes no pertenecen a este local");
    }
    return unique;
  }

  async findAll(tenantId: string) {
    const users = await this.prisma.user.findMany({
      where: { tenantId },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      include: {
        branches: {
          include: {
            branch: { select: { id: true, name: true, code: true, city: true } },
          },
        },
      },
    });
    return users.map((u) => this.toPublic(u));
  }

  async create(tenantId: string, actorId: string, dto: CreateUserDto) {
    const existing = await this.prisma.user.findUnique({
      where: { tenantId_username: { tenantId, username: dto.username } },
    });
    if (existing) {
      throw new ConflictException("Ya existe un usuario con ese nombre de usuario");
    }

    const allBranches = dto.allBranches ?? dto.role === "OWNER";
    let targetBranchIds = dto.branchIds
      ? await this.validateBranchIds(tenantId, dto.branchIds)
      : [];

    if (!allBranches && targetBranchIds.length === 0) {
      const firstBranch = await this.prisma.branch.findFirst({
        where: { tenantId, isActive: true },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (firstBranch) targetBranchIds = [firstBranch.id];
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const pinHash = dto.pin ? await bcrypt.hash(dto.pin, 10) : null;

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          tenantId,
          name: dto.name,
          username: dto.username,
          passwordHash,
          pinHash,
          role: dto.role,
          allBranches,
        },
      });

      for (const branchId of targetBranchIds) {
        await tx.userBranch.create({
          data: { tenantId, userId: created.id, branchId },
        });
      }

      return tx.user.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          branches: {
            include: {
              branch: { select: { id: true, name: true, code: true, city: true } },
            },
          },
        },
      });
    });

    await this.audit.log({
      tenantId,
      userId: actorId,
      action: "USER_CREATED",
      entity: "User",
      entityId: user.id,
      metadata: {
        name: user.name,
        username: user.username,
        role: user.role,
        allBranches: user.allBranches,
        hasPin: Boolean(pinHash),
      },
    });

    return this.toPublic(user);
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateUserDto) {
    const existing = await this.prisma.user.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException("Usuario no encontrado");

    const nextRole = dto.role ?? existing.role;
    const nextActive = dto.isActive ?? existing.isActive;
    const removesLastOwner =
      existing.role === "OWNER" &&
      existing.isActive &&
      (!nextActive || nextRole !== "OWNER");

    if (removesLastOwner) {
      const otherActiveOwners = await this.prisma.user.count({
        where: {
          tenantId,
          role: "OWNER",
          isActive: true,
          id: { not: id },
        },
      });
      if (otherActiveOwners === 0) {
        throw new ConflictException("Debe existir al menos un administrador activo");
      }
    }

    const nextAllBranches = dto.allBranches ?? existing.allBranches;
    const validatedBranchIds =
      dto.branchIds !== undefined
        ? await this.validateBranchIds(tenantId, dto.branchIds)
        : undefined;

    if (!nextAllBranches && validatedBranchIds !== undefined && validatedBranchIds.length === 0) {
      throw new BadRequestException("Asigna al menos una sede al integrante");
    }

    const data: Prisma.UserUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.allBranches !== undefined) data.allBranches = dto.allBranches;
    if (dto.password !== undefined) {
      data.passwordHash = await bcrypt.hash(dto.password, 10);
    }
    if (dto.pin !== undefined) {
      data.pinHash = dto.pin === null ? null : await bcrypt.hash(dto.pin, 10);
    }
    if (nextRole !== "OWNER") {
      data.pinHash = null;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data });

      if (validatedBranchIds !== undefined) {
        await tx.userBranch.deleteMany({ where: { tenantId, userId: id } });
        for (const branchId of validatedBranchIds) {
          await tx.userBranch.create({
            data: { tenantId, userId: id, branchId },
          });
        }
      }

      return tx.user.findUniqueOrThrow({
        where: { id },
        include: {
          branches: {
            include: {
              branch: { select: { id: true, name: true, code: true, city: true } },
            },
          },
        },
      });
    });

    const nameChanged = dto.name !== undefined && dto.name !== existing.name;
    const roleChanged = dto.role !== undefined && dto.role !== existing.role;
    const activeChanged =
      dto.isActive !== undefined && dto.isActive !== existing.isActive;
    const passwordChanged = dto.password !== undefined;
    const pinChanged =
      dto.pin !== undefined ||
      (nextRole !== "OWNER" && existing.pinHash !== null);

    const changed: string[] = [];
    if (nameChanged) changed.push("name");
    if (roleChanged) changed.push("role");
    if (activeChanged) changed.push("isActive");
    if (passwordChanged) changed.push("password");
    if (pinChanged) changed.push("pin");
    if (dto.allBranches !== undefined || dto.branchIds !== undefined) {
      changed.push("branches");
    }

    let hasSpecificAction = false;

    if (activeChanged) {
      hasSpecificAction = true;
      await this.audit.log({
        tenantId,
        userId: actorId,
        action: dto.isActive ? "USER_ACTIVATED" : "USER_DEACTIVATED",
        entity: "User",
        entityId: updated.id,
        metadata: { name: updated.name, username: updated.username },
      });
    }

    if (roleChanged) {
      hasSpecificAction = true;
      await this.audit.log({
        tenantId,
        userId: actorId,
        action: "USER_ROLE_CHANGED",
        entity: "User",
        entityId: updated.id,
        metadata: { name: updated.name, from: existing.role, to: nextRole },
      });
    }

    if (passwordChanged) {
      hasSpecificAction = true;
      await this.audit.log({
        tenantId,
        userId: actorId,
        action: "PASSWORD_CHANGED",
        entity: "User",
        entityId: updated.id,
        metadata: { name: updated.name, username: updated.username },
      });
    }

    if (pinChanged) {
      hasSpecificAction = true;
      await this.audit.log({
        tenantId,
        userId: actorId,
        action: "PIN_CHANGED",
        entity: "User",
        entityId: updated.id,
        metadata: {
          name: updated.name,
          username: updated.username,
          cleared: dto.pin === null || nextRole !== "OWNER",
        },
      });
    }

    if (nameChanged || !hasSpecificAction) {
      await this.audit.log({
        tenantId,
        userId: actorId,
        action: "USER_UPDATED",
        entity: "User",
        entityId: updated.id,
        metadata: {
          name: updated.name,
          username: updated.username,
          changed,
        },
      });
    }

    return this.toPublic(updated);
  }
}
