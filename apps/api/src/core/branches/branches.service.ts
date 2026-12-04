import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import type {
  CreateBranchDto,
  CreateCashRegisterDto,
  CreateStationDto,
  UpdateBranchDto,
  UpdateCashRegisterDto,
  UpdateStationDto,
} from "./branches.dto";

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listAccessible(tenantId: string, userId: string, allBranches: boolean) {
    if (allBranches) {
      return this.prisma.branch.findMany({
        where: { tenantId, isActive: true },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          code: true,
          city: true,
          isActive: true,
        },
      });
    }

    const assignments = await this.prisma.userBranch.findMany({
      where: { tenantId, userId, branch: { isActive: true } },
      orderBy: { createdAt: "asc" },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
            isActive: true,
          },
        },
      },
    });
    return assignments.map((a) => a.branch);
  }

  async manage(tenantId: string, allBranches: boolean) {
    if (!allBranches) {
      throw new ForbiddenException("Solo el dueño con acceso global puede administrar sedes");
    }

    const [tenant, branches] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { maxBranches: true },
      }),
      this.prisma.branch.findMany({
        where: { tenantId },
        orderBy: { createdAt: "asc" },
        include: {
          _count: {
            select: {
              tables: true,
              cashRegisters: true,
              stations: true,
              userBranches: true,
            },
          },
          cashShifts: {
            where: { status: "OPEN" },
            select: { id: true },
          },
        },
      }),
    ]);

    return {
      maxBranches: tenant?.maxBranches ?? 1,
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        code: b.code,
        city: b.city,
        address: b.address,
        phone: b.phone,
        isActive: b.isActive,
        createdAt: b.createdAt,
        counts: b._count,
        openShiftsCount: b.cashShifts.length,
      })),
    };
  }

  async createBranch(
    tenantId: string,
    userId: string,
    allBranches: boolean,
    dto: CreateBranchDto,
  ) {
    if (!allBranches) {
      throw new ForbiddenException("Solo el dueño con acceso global puede crear sedes");
    }

    const branch = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { maxBranches: true },
      });
      if (!tenant) throw new NotFoundException("Local no encontrado");

      const currentCount = await tx.branch.count({ where: { tenantId } });
      if (currentCount >= tenant.maxBranches) {
        throw new ConflictException(
          `Has alcanzado el límite de ${tenant.maxBranches} sede(s) de tu plan`,
        );
      }

      const duplicate = await tx.branch.findUnique({
        where: { tenantId_code: { tenantId, code: dto.code } },
      });
      if (duplicate) {
        throw new ConflictException("Ya existe una sede con ese código");
      }

      const created = await tx.branch.create({
        data: {
          tenantId,
          name: dto.name.trim(),
          code: dto.code.trim().toLowerCase(),
          city: dto.city.trim(),
          address: dto.address?.trim() || null,
          phone: dto.phone?.trim() || null,
          isActive: true,
        },
      });

      await tx.cashRegister.create({
        data: {
          tenantId,
          branchId: created.id,
          name: "Caja Principal",
          isActive: true,
        },
      });

      const barStation = await tx.station.create({
        data: {
          tenantId,
          branchId: created.id,
          name: "Barra Principal",
          key: "BAR",
          sortOrder: 0,
          isActive: true,
        },
      });

      const kitchenStation = await tx.station.create({
        data: {
          tenantId,
          branchId: created.id,
          name: "Cocina",
          key: "KITCHEN",
          sortOrder: 1,
          isActive: true,
        },
      });

      for (let num = 1; num <= 6; num++) {
        await tx.table.create({
          data: {
            tenantId,
            branchId: created.id,
            name: `Mesa ${num}`,
            number: num,
            capacity: 4,
            zone: "Salón Principal",
            status: "FREE",
            isActive: true,
          },
        });
      }

      const products = await tx.product.findMany({ where: { tenantId } });
      for (const product of products) {
        const stationId =
          product.stationKey === "KITCHEN" ? kitchenStation.id : barStation.id;
        await tx.branchProduct.create({
          data: {
            tenantId,
            branchId: created.id,
            productId: product.id,
            stock: 0,
            minStock: product.minStock,
            isActive: product.isActive,
            stationId,
          },
        });
      }

      return created;
    });

    await this.audit.log({
      tenantId,
      branchId: branch.id,
      userId,
      action: "BRANCH_CREATED",
      entity: "Branch",
      entityId: branch.id,
      metadata: {
        name: branch.name,
        code: branch.code,
        city: branch.city,
      },
    });

    return branch;
  }

  async updateBranch(
    tenantId: string,
    userId: string,
    allBranches: boolean,
    branchId: string,
    dto: UpdateBranchDto,
  ) {
    if (!allBranches) {
      throw new ForbiddenException("Solo el dueño con acceso global puede editar sedes");
    }

    const existing = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
    });
    if (!existing) throw new NotFoundException("Sede no encontrada");

    if (dto.isActive === false) {
      const [openShifts, otherActive] = await Promise.all([
        this.prisma.cashShift.count({
          where: { tenantId, branchId, status: "OPEN" },
        }),
        this.prisma.branch.count({
          where: { tenantId, isActive: true, id: { not: branchId } },
        }),
      ]);
      if (openShifts > 0) {
        throw new ConflictException("No puedes desactivar una sede con turnos abiertos");
      }
      if (otherActive === 0) {
        throw new ConflictException("Debe existir al menos una sede activa");
      }
    }

    const updated = await this.prisma.branch.update({
      where: { id: branchId },
      data: {
        name: dto.name?.trim(),
        city: dto.city?.trim(),
        address: dto.address !== undefined ? dto.address?.trim() || null : undefined,
        phone: dto.phone !== undefined ? dto.phone?.trim() || null : undefined,
        isActive: dto.isActive,
      },
    });

    await this.audit.log({
      tenantId,
      branchId: updated.id,
      userId,
      action: "BRANCH_UPDATED",
      entity: "Branch",
      entityId: updated.id,
      metadata: {
        name: updated.name,
        city: updated.city,
        isActive: updated.isActive,
      },
    });

    return updated;
  }

  async listRegisters(tenantId: string, branchId: string) {
    const registers = await this.prisma.cashRegister.findMany({
      where: { tenantId, branchId },
      orderBy: { createdAt: "asc" },
      include: {
        cashShifts: {
          where: { status: "OPEN" },
          select: { id: true, openedAt: true, openedBy: { select: { name: true } } },
          take: 1,
        },
      },
    });
    return registers.map((r) => ({
      id: r.id,
      name: r.name,
      isActive: r.isActive,
      openShift: r.cashShifts[0] ?? null,
      createdAt: r.createdAt,
    }));
  }

  async createRegister(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateCashRegisterDto,
  ) {
    const name = dto.name.trim();
    const existing = await this.prisma.cashRegister.findUnique({
      where: { branchId_name: { branchId, name } },
    });
    if (existing) {
      throw new ConflictException("Ya existe una caja con ese nombre en esta sede");
    }

    const register = await this.prisma.cashRegister.create({
      data: { tenantId, branchId, name, isActive: true },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "CASH_REGISTER_CREATED",
      entity: "CashRegister",
      entityId: register.id,
      metadata: { name: register.name },
    });

    return register;
  }

  async updateRegister(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateCashRegisterDto,
  ) {
    const existing = await this.prisma.cashRegister.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Caja no encontrada");

    if (dto.name !== undefined && dto.name.trim() !== existing.name) {
      const duplicate = await this.prisma.cashRegister.findUnique({
        where: { branchId_name: { branchId, name: dto.name.trim() } },
      });
      if (duplicate) {
        throw new ConflictException("Ya existe una caja con ese nombre en esta sede");
      }
    }

    if (dto.isActive === false) {
      const [openShift, otherActive] = await Promise.all([
        this.prisma.cashShift.count({
          where: { cashRegisterId: id, status: "OPEN" },
        }),
        this.prisma.cashRegister.count({
          where: { tenantId, branchId, isActive: true, id: { not: id } },
        }),
      ]);
      if (openShift > 0) {
        throw new ConflictException("No puedes desactivar una caja con turno abierto");
      }
      if (otherActive === 0) {
        throw new ConflictException("Debe existir al menos una caja activa en la sede");
      }
    }

    const updated = await this.prisma.cashRegister.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        isActive: dto.isActive,
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "CASH_REGISTER_UPDATED",
      entity: "CashRegister",
      entityId: updated.id,
      metadata: { name: updated.name, isActive: updated.isActive },
    });

    return updated;
  }

  async listStations(tenantId: string, branchId: string) {
    return this.prisma.station.findMany({
      where: { tenantId, branchId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  }

  async createStation(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateStationDto,
  ) {
    const key = dto.key.trim().toUpperCase();
    const station = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { maxStations: true },
      });
      if (!tenant) throw new NotFoundException("Local no encontrado");

      const currentCount = await tx.station.count({
        where: { tenantId, branchId, isActive: true },
      });
      if (currentCount >= (tenant.maxStations ?? 1)) {
        throw new ConflictException(
          `Has alcanzado el límite de ${tenant.maxStations ?? 1} estación(es) activa(s) de tu plan`,
        );
      }

      const existing = await tx.station.findUnique({
        where: { branchId_key: { branchId, key } },
      });
      if (existing) {
        throw new ConflictException("Ya existe una estación con esa clave en esta sede");
      }

      return tx.station.create({
        data: {
          tenantId,
          branchId,
          name: dto.name.trim(),
          key,
          sortOrder: dto.sortOrder ?? 0,
          isActive: true,
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "STATION_CREATED",
      entity: "Station",
      entityId: station.id,
      metadata: { name: station.name, key: station.key },
    });

    return station;
  }

  async updateStation(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateStationDto,
  ) {
    const existing = await this.prisma.station.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Estación no encontrada");

    if (dto.isActive === false) {
      const otherActive = await this.prisma.station.count({
        where: { tenantId, branchId, isActive: true, id: { not: id } },
      });
      if (otherActive === 0) {
        throw new ConflictException(
          "Debe existir al menos una estación activa en la sede",
        );
      }
    }

    if (dto.name !== undefined && dto.name.trim().length < 2) {
      throw new BadRequestException("El nombre de la estación es obligatorio");
    }

    const reactivating = dto.isActive === true && !existing.isActive;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (reactivating) {
        const [tenant, currentActive] = await Promise.all([
          tx.tenant.findUnique({
            where: { id: tenantId },
            select: { maxStations: true },
          }),
          tx.station.count({ where: { tenantId, branchId, isActive: true } }),
        ]);
        if (tenant && currentActive >= tenant.maxStations) {
          throw new ForbiddenException(
            `Límite de ${tenant.maxStations} estaciones alcanzado para el plan actual`,
          );
        }
      }

      return tx.station.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          sortOrder: dto.sortOrder,
          isActive: dto.isActive,
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "STATION_UPDATED",
      entity: "Station",
      entityId: updated.id,
      metadata: { name: updated.name, key: updated.key, isActive: updated.isActive },
    });

    return updated;
  }
}
