import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../core/prisma/prisma.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { AuditService } from "../../core/audit/audit.service";
import { SOCKET_EVENTS } from "@app/shared";
import type { CreateZoneDto, SaveFloorLayoutDto, UpdateZoneDto } from "./tables.dto";

@Injectable()
export class ZonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  async findAll(tenantId: string, branchId: string, includeInactive = false) {
    // EN: Backfill missing Zone rows from free-text Table.zone names so legacy/seeded branches always render floors.
    // ES: Crea automáticamente las zonas faltantes a partir de Table.zone para que sedes previas o recién creadas funcionen directo.
    const existingZones = await this.prisma.zone.findMany({
      where: { tenantId, branchId },
      orderBy: [{ floorNumber: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    });

    const knownNames = new Set(existingZones.map((z) => z.name));
    const tableZones = await this.prisma.table.findMany({
      where: { tenantId, branchId },
      select: { id: true, zone: true, zoneId: true },
      distinct: ["zone"],
    });

    for (const tz of tableZones) {
      if (!knownNames.has(tz.zone)) {
        const created = await this.prisma.zone.upsert({
          where: { branchId_name: { branchId, name: tz.zone } },
          create: {
            tenantId,
            branchId,
            name: tz.zone,
            floorNumber: 1,
            color: /vip|palco/i.test(tz.zone)
              ? "#A855F7"
              : /terraza/i.test(tz.zone)
                ? "#10B981"
                : "#F59E0B",
            sortOrder: existingZones.length,
          },
          update: {},
        });
        knownNames.add(tz.zone);
        existingZones.push(created);
      }
    }

    // Ensure all tables with matching zone name link to their zoneId
    for (const z of existingZones) {
      await this.prisma.table.updateMany({
        where: { tenantId, branchId, zone: z.name, zoneId: null },
        data: { zoneId: z.id },
      });
    }

    return existingZones
      .filter((z) => includeInactive || z.isActive)
      .sort((a, b) => a.floorNumber - b.floorNumber || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateZoneDto,
  ) {
    const dup = await this.prisma.zone.findUnique({
      where: { branchId_name: { branchId, name: dto.name.trim() } },
    });
    if (dup) {
      throw new ConflictException("Ya existe una zona o piso con ese nombre en esta sede");
    }

    const zone = await this.prisma.zone.create({
      data: {
        tenantId,
        branchId,
        name: dto.name.trim(),
        floorNumber: dto.floorNumber,
        color: dto.color,
        sortOrder: dto.sortOrder,
        defaultStationId: dto.defaultStationId ?? null,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ZONE_UPDATED, {
      zoneId: zone.id,
      name: zone.name,
    });
    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "ZONE_CREATED",
      entity: "Zone",
      entityId: zone.id,
      metadata: { name: zone.name, floorNumber: zone.floorNumber },
    });

    return zone;
  }

  async update(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateZoneDto,
  ) {
    const existing = await this.prisma.zone.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Zona no encontrada");

    const nextName = dto.name?.trim();
    if (nextName && nextName !== existing.name) {
      const dup = await this.prisma.zone.findUnique({
        where: { branchId_name: { branchId, name: nextName } },
      });
      if (dup) throw new ConflictException("Ya existe una zona con ese nombre en esta sede");
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.zone.update({
        where: { id },
        data: {
          ...(nextName ? { name: nextName } : {}),
          ...(dto.floorNumber !== undefined ? { floorNumber: dto.floorNumber } : {}),
          ...(dto.color !== undefined ? { color: dto.color } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.defaultStationId !== undefined ? { defaultStationId: dto.defaultStationId } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
      if (nextName && nextName !== existing.name) {
        await tx.table.updateMany({
          where: { tenantId, branchId, zoneId: id },
          data: { zone: nextName },
        });
      }
      return saved;
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ZONE_UPDATED, {
      zoneId: updated.id,
      name: updated.name,
    });
    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "ZONE_UPDATED",
      entity: "Zone",
      entityId: updated.id,
      metadata: { name: updated.name, floorNumber: updated.floorNumber },
    });

    return updated;
  }

  async saveLayout(
    tenantId: string,
    branchId: string,
    userId: string,
    zoneId: string,
    dto: SaveFloorLayoutDto,
  ) {
    const zone = await this.prisma.zone.findFirst({
      where: { id: zoneId, tenantId, branchId },
    });
    if (!zone) throw new NotFoundException("Zona o piso no encontrado");

    const updated = await this.prisma.$transaction(async (tx) => {
      const savedZone = await tx.zone.update({
        where: { id: zoneId },
        data: {
          landmarks: dto.landmarks as unknown as Prisma.InputJsonValue,
        },
      });

      for (const item of dto.tables) {
        await tx.table.updateMany({
          where: { id: item.id, tenantId, branchId },
          data: {
            posX: item.posX,
            posY: item.posY,
            width: item.width,
            height: item.height,
            shape: item.shape,
          },
        });
      }
      return savedZone;
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ZONE_UPDATED, {
      zoneId: updated.id,
      name: updated.name,
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
      zoneId: updated.id,
      layoutUpdated: true,
    });
    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "FLOOR_LAYOUT_SAVED",
      entity: "Zone",
      entityId: zoneId,
      metadata: {
        tablesPositioned: dto.tables.length,
        landmarksCount: dto.landmarks.length,
      },
    });

    return updated;
  }
}
