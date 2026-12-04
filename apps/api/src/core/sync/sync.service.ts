import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { OrdersService } from "../../modules/orders/orders.service";
import { PaymentsService } from "../payments/payments.service";
import type { SyncBatchDto } from "./sync.dto";

export interface SyncMapping {
  clientUuid: string;
  serverId: string;
}

export interface SyncErrorItem {
  idempotencyKey: string;
  action: string;
  message: string;
}

@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly paymentsService: PaymentsService,
  ) {}

  private asString(val: unknown): string | undefined {
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
  }

  private asNumber(val: unknown): number | undefined {
    return typeof val === "number" && Number.isFinite(val) ? val : undefined;
  }

  /**
   * EN: Resolves an offline order reference in 3 tiers: real server UUID -> in-batch clientMap (for
   *     CREATE_ORDER + ADD_ITEMS queued in the same offline sync) -> persisted Order.clientUuid lookup.
   * ES: Resuelve referencias de comandas offline en 3 niveles: UUID real -> mapa local del lote (cuando
   *     CREATE_ORDER + ADD_ITEMS viajan en la misma sincronización) -> consulta en DB por clientUuid.
   */
  private async resolveOrderId(
    tenantId: string,
    branchId: string,
    payload: Record<string, unknown>,
    clientMap: Map<string, string>,
  ): Promise<string | null> {
    const rawOrderId = this.asString(payload.orderId);
    if (rawOrderId && !rawOrderId.startsWith("offline:")) {
      return rawOrderId;
    }

    const fromPrefix = rawOrderId?.startsWith("offline:")
      ? rawOrderId.slice("offline:".length)
      : undefined;
    const clientUuid = this.asString(payload.orderClientUuid) ?? fromPrefix;
    if (!clientUuid) return null;

    const mapped = clientMap.get(clientUuid);
    if (mapped) return mapped;

    const found = await this.prisma.order.findFirst({
      where: { tenantId, branchId, clientUuid },
      select: { id: true },
    });
    if (found) {
      clientMap.set(clientUuid, found.id);
      return found.id;
    }
    return null;
  }

  async processBatch(
    tenantId: string,
    branchId: string,
    userId: string,
    role: string,
    dto: SyncBatchDto,
  ): Promise<{
    processed: number;
    mappings: SyncMapping[];
    errors: SyncErrorItem[];
  }> {
    const clientMap = new Map<string, string>();
    const mappings: SyncMapping[] = [];
    const errors: SyncErrorItem[] = [];
    let processed = 0;

    for (const mut of dto.mutations) {
      const payload = mut.payloadJson;
      try {
        if (mut.action === "CREATE_ORDER") {
          const clientUuid =
            this.asString(payload.clientUuid) ?? mut.idempotencyKey;

          const existing = await this.prisma.order.findFirst({
            where: { tenantId, branchId, clientUuid },
            select: { id: true },
          });
          if (existing) {
            clientMap.set(clientUuid, existing.id);
            mappings.push({ clientUuid, serverId: existing.id });
            processed += 1;
            continue;
          }

          const rawType = this.asString(payload.type);
          const type = rawType === "QUICK_BAR" ? "QUICK_BAR" : "TABLE";
          const tableId = this.asString(payload.tableId);
          const promoterId = this.asString(payload.promoterId) ?? null;
          const notes = this.asString(payload.notes);

          let created;
          try {
            created = await this.ordersService.create(tenantId, branchId, userId, {
              type,
              ...(tableId ? { tableId } : {}),
              ...(promoterId ? { promoterId } : {}),
              ...(notes ? { notes } : {}),
              clientUuid,
              offlineCreatedAt: mut.timestamp,
            });
          } catch (createErr) {
            if ((createErr as { code?: string })?.code === "P2002") {
              const concurrent = await this.prisma.order.findFirst({
                where: { tenantId, branchId, clientUuid },
                select: { id: true },
              });
              if (concurrent) {
                clientMap.set(clientUuid, concurrent.id);
                mappings.push({ clientUuid, serverId: concurrent.id });
                processed += 1;
                continue;
              }
            }
            throw createErr;
          }
          clientMap.set(clientUuid, created.id);
          mappings.push({ clientUuid, serverId: created.id });
          processed += 1;
          continue;
        }

        if (mut.action === "ADD_ITEMS") {
          const orderId = await this.resolveOrderId(
            tenantId,
            branchId,
            payload,
            clientMap,
          );
          if (!orderId) {
            throw new BadRequestException(
              "No se encontró la comanda destino para sincronizar productos",
            );
          }

          const rawItems = Array.isArray(payload.items) ? payload.items : [];
          const items: { productId: string; quantity: number; notes?: string }[] = [];
          for (const rawItem of rawItems) {
            if (!rawItem || typeof rawItem !== "object") continue;
            const rec = rawItem as Record<string, unknown>;
            const productId = this.asString(rec.productId);
            const qty = Math.max(1, Math.trunc(this.asNumber(rec.quantity) ?? 1));
            const notes = this.asString(rec.notes);
            if (productId) {
              items.push({ productId, quantity: qty, ...(notes ? { notes } : {}) });
            }
          }
          if (items.length === 0) {
            throw new BadRequestException("Lote de ítems vacío");
          }

          const existingItem = await this.prisma.orderItem.findFirst({
            where: {
              tenantId,
              branchId,
              orderId,
              clientUuid: mut.idempotencyKey,
            },
            select: { id: true },
          });
          if (existingItem) {
            processed += 1;
            continue;
          }

          const offlineDate = !Number.isNaN(Date.parse(mut.timestamp))
            ? new Date(mut.timestamp)
            : new Date();
          await this.ordersService.addItems(
            tenantId,
            branchId,
            userId,
            orderId,
            { items },
            { clientUuid: mut.idempotencyKey, offlineCreatedAt: offlineDate },
          );
          processed += 1;
          continue;
        }

        if (mut.action === "CANCEL_ORDER") {
          const orderId = await this.resolveOrderId(
            tenantId,
            branchId,
            payload,
            clientMap,
          );
          if (!orderId) {
            throw new BadRequestException("Comanda no encontrada para cancelar");
          }
          const order = await this.prisma.order.findFirst({
            where: { id: orderId, tenantId, branchId },
            select: { status: true },
          });
          if (order?.status === "CANCELLED") {
            processed += 1;
            continue;
          }
          await this.ordersService.cancel(tenantId, branchId, orderId);
          processed += 1;
          continue;
        }

        if (mut.action === "RECORD_PAYMENT") {
          if (role !== "OWNER" && role !== "CASHIER") {
            throw new BadRequestException(
              "Solo Dueño o Cajero puede sincronizar pagos",
            );
          }
          const orderId = await this.resolveOrderId(
            tenantId,
            branchId,
            payload,
            clientMap,
          );
          if (!orderId) {
            throw new BadRequestException("Comanda no encontrada para cobrar");
          }
          const order = await this.prisma.order.findFirst({
            where: { id: orderId, tenantId, branchId },
            select: { status: true },
          });
          if (order?.status === "PAID") {
            processed += 1;
            continue;
          }

          const rawPayments = Array.isArray(payload.payments)
            ? payload.payments
            : [];
          const payments: {
            method: "CASH" | "NEQUI" | "CARD" | "OTHER";
            amountCop: number;
            reference?: string;
          }[] = [];
          for (const rawP of rawPayments) {
            if (!rawP || typeof rawP !== "object") continue;
            const rec = rawP as Record<string, unknown>;
            const method = this.asString(rec.method);
            const amountCop = Math.trunc(this.asNumber(rec.amountCop) ?? 0);
            const reference = this.asString(rec.reference);
            if (
              amountCop > 0 &&
              (method === "CASH" ||
                method === "NEQUI" ||
                method === "CARD" ||
                method === "OTHER")
            ) {
              payments.push({
                method,
                amountCop,
                ...(reference ? { reference } : {}),
              });
            }
          }
          if (payments.length === 0) {
            throw new BadRequestException("Pagos vacíos o inválidos");
          }

          const cashRegisterId = this.asString(payload.cashRegisterId);
          await this.paymentsService.create(tenantId, branchId, userId, orderId, {
            payments,
            clientUuid: mut.idempotencyKey,
            ...(cashRegisterId ? { cashRegisterId } : {}),
          });
          processed += 1;
          continue;
        }
      } catch (err) {
        errors.push({
          idempotencyKey: mut.idempotencyKey,
          action: mut.action,
          message:
            err instanceof Error ? err.message : "Error sincronizando mutación",
        });
      }
    }

    return { processed, mappings, errors };
  }
}
