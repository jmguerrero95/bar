import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { SOCKET_EVENTS } from "@app/shared";
import * as crypto from "crypto";
import { PrismaService } from "../../core/prisma/prisma.service";
import { lockBottleKeepRow } from "../../core/prisma/tx-lock.util";
import { AuditService } from "../../core/audit/audit.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import type { CreateBottleKeepDto, UpdateBottleKeepDto } from "./operations.dto";

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function generateBottleKeepCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `BK-${suffix}`;
}

@Injectable()
export class BottleKeepService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  async list(
    tenantId: string,
    branchId: string,
    query: { status?: string; search?: string },
  ) {
    const q = query.search?.trim();
    const rows = await this.prisma.bottleKeep.findMany({
      where: {
        tenantId,
        branchId,
        ...(query.status
          ? {
              status: query.status as
                | "STORED"
                | "RETRIEVED"
                | "EXPIRED"
                | "DISCARDED",
            }
          : {}),
        ...(q
          ? {
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { customerName: { contains: q, mode: "insensitive" } },
                { customerPhone: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: [{ status: "asc" }, { storedAt: "desc" }],
      include: {
        product: { select: { id: true, name: true } },
        storedBy: { select: { id: true, name: true } },
        retrievedBy: { select: { id: true, name: true } },
      },
    });
    const now = Date.now();
    return rows.map((r) => ({
      ...r,
      isExpired: r.status === "STORED" && r.expiresAt.getTime() < now,
    }));
  }

  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateBottleKeepDto,
  ) {
    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, tenantId },
      select: { id: true, name: true },
    });
    if (!product) throw new BadRequestException("Producto de botella inválido");

    const expiresAt = new Date(
      Date.now() + (dto.expiryDays ?? 30) * 24 * 60 * 60 * 1000,
    );

    let created = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = generateBottleKeepCode();
      try {
        created = await this.prisma.bottleKeep.create({
          data: {
            tenantId,
            branchId,
            code,
            customerName: dto.customerName,
            customerPhone: dto.customerPhone,
            customerDoc: dto.customerDoc ?? null,
            productId: product.id,
            orderId: dto.orderId ?? null,
            remainingPct: dto.remainingPct ?? 50,
            remainingDesc: dto.remainingDesc ?? null,
            status: "STORED",
            storedById: userId,
            expiresAt,
            notes: dto.notes ?? null,
          },
          include: {
            product: { select: { id: true, name: true } },
            storedBy: { select: { id: true, name: true } },
          },
        });
        break;
      } catch (err) {
        if ((err as { code?: string })?.code === "P2002" && attempt < 9) continue;
        throw err;
      }
    }

    if (!created) {
      throw new ConflictException("No se pudo generar código único de guarda");
    }

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "BOTTLE_KEEP_STORED",
      entity: "BottleKeep",
      entityId: created.id,
      metadata: {
        code: created.code,
        customerName: created.customerName,
        productName: product.name,
        remainingPct: created.remainingPct,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.BOTTLE_KEEP_UPDATED, {
      id: created.id,
      code: created.code,
    });
    return created;
  }

  async retrieve(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
  ) {
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockBottleKeepRow(tx, id);
      const record = await tx.bottleKeep.findFirst({
        where: { id, tenantId, branchId },
        include: { product: { select: { name: true } } },
      });
      if (!record) throw new NotFoundException("Botella guardada no encontrada");
      if (record.status !== "STORED") {
        throw new ConflictException(
          `Esta botella ya no está en custodia (estado: ${record.status})`,
        );
      }
      if (record.expiresAt < now) {
        await tx.bottleKeep.update({
          where: { id: record.id },
          data: { status: "EXPIRED" },
        });
        throw new BadRequestException("La fecha de custodia de esta botella venció");
      }

      return tx.bottleKeep.update({
        where: { id: record.id },
        data: {
          status: "RETRIEVED",
          retrievedAt: now,
          retrievedById: userId,
        },
        include: {
          product: { select: { id: true, name: true } },
          storedBy: { select: { id: true, name: true } },
          retrievedBy: { select: { id: true, name: true } },
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "BOTTLE_KEEP_RETRIEVED",
      entity: "BottleKeep",
      entityId: updated.id,
      metadata: { code: updated.code, customerName: updated.customerName },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.BOTTLE_KEEP_UPDATED, {
      id: updated.id,
      status: updated.status,
    });
    return updated;
  }

  async update(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateBottleKeepDto,
  ) {
    const existing = await this.prisma.bottleKeep.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Botella guardada no encontrada");

    const updated = await this.prisma.bottleKeep.update({
      where: { id: existing.id },
      data: {
        ...(dto.remainingPct !== undefined ? { remainingPct: dto.remainingPct } : {}),
        ...(dto.remainingDesc !== undefined ? { remainingDesc: dto.remainingDesc } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      },
      include: {
        product: { select: { id: true, name: true } },
        storedBy: { select: { id: true, name: true } },
        retrievedBy: { select: { id: true, name: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "BOTTLE_KEEP_UPDATED",
      entity: "BottleKeep",
      entityId: updated.id,
      metadata: { status: updated.status, remainingPct: updated.remainingPct },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.BOTTLE_KEEP_UPDATED, {
      id: updated.id,
      status: updated.status,
    });
    return updated;
  }
}
