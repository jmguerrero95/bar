import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { CreateUserDto, UpdateUserDto } from "./users.dto";

interface UserBranchRef {
  branch: { id: string; name: string; code: string; city: string };
}

interface UserZoneRef {
  zone: { id: string; name: string; branchId: string; floorNumber: number };
}

interface UserRecord {
  id: string;
  name: string;
  username: string;
  role: string;
  allBranches: boolean;
  allZones?: boolean;
  isActive: boolean;
  pinHash: string | null;
  quickPinHash?: string | null;
  createdAt: Date;
  branches?: UserBranchRef[];
  zones?: UserZoneRef[];
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly realtime?: RealtimeGateway,
  ) {}

  private toPublic(user: UserRecord) {
    return {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      allBranches: user.allBranches,
      allZones: user.allZones ?? true,
      branches: (user.branches ?? []).map((b) => b.branch),
      zones: (user.zones ?? []).map((z) => z.zone),
      isActive: user.isActive,
      hasPin: Boolean(user.pinHash),
      hasQuickPin: Boolean(user.quickPinHash),
      createdAt: user.createdAt,
    };
  }

  private async validateZoneIds(
    tenantId: string,
    zoneIds: string[],
  ): Promise<{ id: string; branchId: string }[]> {
    const unique = Array.from(new Set(zoneIds));
    if (unique.length === 0) return [];
    const found = await this.prisma.zone.findMany({
      where: { tenantId, id: { in: unique } },
      select: { id: true, branchId: true },
    });
    if (found.length !== unique.length) {
      throw new BadRequestException("Una o más zonas no pertenecen a este local");
    }
    return found;
  }

  private async assertUniqueQuickPin(
    tenantId: string,
    quickPin: string,
    excludeUserId?: string,
  ): Promise<void> {
    // EN: Enforce unique quick-switch PINs per tenant so kiosk PIN entry unambiguously identifies 1 staff member.
    // ES: Garantiza PIN rápido único por local para que el cambio por PIN en barra identifique sin ambigüedad a un único integrante.
    const candidates = await this.prisma.user.findMany({
      where: {
        tenantId,
        isActive: true,
        quickPinHash: { not: null },
        ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      },
      select: { id: true, quickPinHash: true },
    });
    for (const candidate of candidates) {
      if (candidate.quickPinHash && (await bcrypt.compare(quickPin, candidate.quickPinHash))) {
        throw new ConflictException("Ese PIN rápido ya está asignado a otro integrante");
      }
    }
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

  async findAll(
    tenantId: string,
    actorScope?: { actorId: string; actorAllBranches: boolean },
  ) {
    let allowedBranchIds: string[] | null = null;
    if (actorScope && !actorScope.actorAllBranches) {
      const assigned = await this.prisma.userBranch.findMany({
        where: { tenantId, userId: actorScope.actorId },
        select: { branchId: true },
      });
      allowedBranchIds = assigned.map((a) => a.branchId);
    }

    const users = await this.prisma.user.findMany({
      where: {
        tenantId,
        ...(allowedBranchIds !== null
          ? {
              allBranches: false,
              branches: { some: { branchId: { in: allowedBranchIds } } },
            }
          : {}),
      },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      include: {
        branches: {
          include: {
            branch: { select: { id: true, name: true, code: true, city: true } },
          },
        },
        zones: {
          include: {
            zone: { select: { id: true, name: true, branchId: true, floorNumber: true } },
          },
        },
      },
    });
    return users.map((u) => this.toPublic(u));
  }

  async create(
    tenantId: string,
    actorId: string,
    dto: CreateUserDto,
    actorAllBranches = true,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { tenantId_username: { tenantId, username: dto.username } },
    });
    if (existing) {
      throw new ConflictException("Ya existe un usuario con ese nombre de usuario");
    }

    if (!actorAllBranches && dto.allBranches === true) {
      throw new ForbiddenException(
        "Solo un administrador con acceso global puede crear usuarios para todas las sedes",
      );
    }

    const allBranches = actorAllBranches
      ? (dto.allBranches ?? dto.role === "OWNER")
      : false;
    let targetBranchIds = dto.branchIds
      ? await this.validateBranchIds(tenantId, dto.branchIds)
      : [];

    if (!actorAllBranches) {
      const actorBranches = await this.prisma.userBranch.findMany({
        where: { tenantId, userId: actorId },
        select: { branchId: true },
      });
      const allowedSet = new Set(actorBranches.map((b) => b.branchId));
      if (targetBranchIds.length === 0) {
        targetBranchIds = Array.from(allowedSet).slice(0, 1);
      }
      if (targetBranchIds.some((bid) => !allowedSet.has(bid))) {
        throw new ForbiddenException(
          "No puedes asignar integrantes a sedes fuera de tu alcance",
        );
      }
    }

    if (!allBranches && targetBranchIds.length === 0) {
      const firstBranch = await this.prisma.branch.findFirst({
        where: { tenantId, isActive: true },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (firstBranch) targetBranchIds = [firstBranch.id];
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const pinHash =
      dto.role === "OWNER" && dto.pin ? await bcrypt.hash(dto.pin, 10) : null;
    if (dto.quickPin) {
      await this.assertUniqueQuickPin(tenantId, dto.quickPin);
    }
    const quickPinHash = dto.quickPin ? await bcrypt.hash(dto.quickPin, 10) : null;
    const allZones = dto.allZones ?? true;
    const validatedZones =
      dto.zoneIds && dto.zoneIds.length > 0
        ? await this.validateZoneIds(tenantId, dto.zoneIds)
        : [];

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          tenantId,
          name: dto.name,
          username: dto.username,
          passwordHash,
          pinHash,
          quickPinHash,
          role: dto.role,
          allBranches,
          allZones,
        },
      });

      for (const branchId of targetBranchIds) {
        await tx.userBranch.create({
          data: { tenantId, userId: created.id, branchId },
        });
      }

      if (!allZones && validatedZones.length > 0 && typeof tx.userZone?.create === "function") {
        for (const z of validatedZones) {
          await tx.userZone.create({
            data: { tenantId, branchId: z.branchId, userId: created.id, zoneId: z.id },
          });
        }
      }

      return tx.user.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          branches: {
            include: {
              branch: { select: { id: true, name: true, code: true, city: true } },
            },
          },
          zones: {
            include: {
              zone: { select: { id: true, name: true, branchId: true, floorNumber: true } },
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

  async update(
    tenantId: string,
    actorId: string,
    id: string,
    dto: UpdateUserDto,
    actorAllBranches = true,
  ) {
    const existing = await this.prisma.user.findFirst({
      where: { id, tenantId },
      include: { branches: { select: { branchId: true } } },
    });
    if (!existing) throw new NotFoundException("Usuario no encontrado");

    if (!actorAllBranches) {
      if (existing.allBranches) {
        throw new ForbiddenException(
          "No tienes permiso para modificar un administrador global",
        );
      }
      if (dto.allBranches === true) {
        throw new ForbiddenException(
          "No tienes permiso para otorgar acceso a todas las sedes",
        );
      }
      const actorBranches = await this.prisma.userBranch.findMany({
        where: { tenantId, userId: actorId },
        select: { branchId: true },
      });
      const allowedSet = new Set(actorBranches.map((b) => b.branchId));
      const targetBranches = (existing.branches ?? []).map((b) => b.branchId);
      if (!targetBranches.some((bid) => allowedSet.has(bid))) {
        throw new ForbiddenException(
          "No tienes permiso para modificar integrantes de otra sede",
        );
      }
      if (dto.branchIds?.some((bid) => !allowedSet.has(bid))) {
        throw new ForbiddenException(
          "No puedes asignar sedes fuera de tu alcance",
        );
      }
    }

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
    if (dto.allZones !== undefined) data.allZones = dto.allZones;
    if (dto.password !== undefined) {
      data.passwordHash = await bcrypt.hash(dto.password, 10);
    }
    if (dto.pin !== undefined) {
      data.pinHash = dto.pin === null ? null : await bcrypt.hash(dto.pin, 10);
    }
    if (dto.quickPin !== undefined) {
      if (dto.quickPin === null) {
        data.quickPinHash = null;
      } else {
        await this.assertUniqueQuickPin(tenantId, dto.quickPin, id);
        data.quickPinHash = await bcrypt.hash(dto.quickPin, 10);
      }
    }
    if (nextRole !== "OWNER") {
      data.pinHash = null;
    }

    const validatedZones =
      dto.zoneIds !== undefined ? await this.validateZoneIds(tenantId, dto.zoneIds) : undefined;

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

      if (validatedZones !== undefined && typeof tx.userZone?.deleteMany === "function") {
        await tx.userZone.deleteMany({ where: { tenantId, userId: id } });
        if ((dto.allZones ?? existing.allZones) === false) {
          for (const z of validatedZones) {
            await tx.userZone.create({
              data: { tenantId, branchId: z.branchId, userId: id, zoneId: z.id },
            });
          }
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
          zones: {
            include: {
              zone: { select: { id: true, name: true, branchId: true, floorNumber: true } },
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

    if (
      (dto.isActive === false) ||
      passwordChanged ||
      dto.allBranches === false ||
      dto.branchIds !== undefined
    ) {
      this.realtime?.disconnectUser(updated.id);
    }

    return this.toPublic(updated);
  }
}
