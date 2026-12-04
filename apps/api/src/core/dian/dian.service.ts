import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SOCKET_EVENTS } from "@app/shared";
import { PrismaService } from "../prisma/prisma.service";
import { lockOrderRow } from "../prisma/tx-lock.util";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { AuditService } from "../audit/audit.service";
import { decryptSecret } from "./crypto.util";
import { getDataEncryptionKey } from "../config/env-security.util";
import { MatiasClient, MatiasLineInput, MatiasRuntimeConfig } from "./matias.client";

interface ResolvedDianContext {
  enabled: boolean;
  sequenceScope: "BRANCH" | "TENANT";
  prefix: string;
  rangeTo: number | null;
  config: MatiasRuntimeConfig | null;
}

@Injectable()
export class DianService implements OnModuleInit, OnModuleDestroy {
  private retryTimer: NodeJS.Timeout | null = null;
  private isSweeping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly matias: MatiasClient,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    this.retryTimer = setInterval(() => {
      void this.processRetryQueue();
    }, 60_000);
  }

  onModuleDestroy() {
    if (this.retryTimer) {
      clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
  }

  getEncryptionKey(): string {
    return getDataEncryptionKey(this.configService, "DIAN_ENCRYPTION_KEY");
  }

  private async resolveEffectiveConfig(
    tenantId: string,
    branchId: string,
  ): Promise<ResolvedDianContext> {
    const [tenant, branch] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId } }),
      this.prisma.branch.findFirst({ where: { id: branchId, tenantId } }),
    ]);

    if (!tenant || !branch) {
      return {
        enabled: false,
        sequenceScope: "TENANT",
        prefix: "POS",
        rangeTo: null,
        config: null,
      };
    }

    const enabled = branch.dianEnabled || tenant.dianEnabled;
    if (!enabled) {
      return {
        enabled: false,
        sequenceScope: "TENANT",
        prefix: branch.dianPrefix ?? tenant.dianPrefix ?? "POS",
        rangeTo: null,
        config: null,
      };
    }

    const useBranchSequence = Boolean(branch.dianEnabled && branch.dianPrefix && branch.dianResolution);
    const environmentRaw = branch.dianEnabled ? branch.dianEnvironment : tenant.dianEnvironment;
    const environment: "SANDBOX" | "PRODUCTION" =
      environmentRaw === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";

    const encryptedKey = branch.dianApiKey || tenant.dianApiKey;
    const apiKey = decryptSecret(encryptedKey, this.getEncryptionKey());
    const companyId = branch.dianCompanyId || tenant.dianCompanyId || null;
    const legalName = branch.dianLegalName || tenant.dianLegalName || tenant.name;
    const nit = branch.dianNit || tenant.dianNit || "";
    const taxTypeRaw = branch.dianEnabled ? branch.dianTaxType : tenant.dianTaxType;
    const taxType: "ICO" | "IVA" | "EXEMPT" =
      taxTypeRaw === "IVA" ? "IVA" : taxTypeRaw === "EXEMPT" ? "EXEMPT" : "ICO";
    const taxRate =
      taxType === "EXEMPT"
        ? 0
        : branch.dianEnabled
          ? branch.dianTaxRate
          : tenant.dianTaxRate;
    const prefix = (branch.dianPrefix || tenant.dianPrefix || "POS").trim();
    const resolution = (branch.dianResolution || tenant.dianResolution || "").trim();
    const rangeFrom = branch.dianRangeFrom ?? tenant.dianRangeFrom ?? 1;
    const rangeTo = branch.dianRangeTo ?? tenant.dianRangeTo ?? null;
    const technicalKey = decryptSecret(
      branch.dianTechnicalKey || tenant.dianTechnicalKey,
      this.getEncryptionKey(),
    );

    if (!apiKey || !prefix || !resolution || !nit) {
      return {
        enabled: true,
        sequenceScope: useBranchSequence ? "BRANCH" : "TENANT",
        prefix,
        rangeTo,
        config: null,
      };
    }

    return {
      enabled: true,
      sequenceScope: useBranchSequence ? "BRANCH" : "TENANT",
      prefix,
      rangeTo,
      config: {
        environment,
        apiKey,
        companyId,
        legalName,
        nit,
        taxType,
        taxRate,
        prefix,
        resolution,
        resolutionDate: (branch.dianResolutionDate ?? tenant.dianResolutionDate)?.toISOString() ?? null,
        rangeFrom,
        rangeTo,
        technicalKey: technicalKey || null,
      },
    };
  }

  /**
   * EN: Distributes global order discounts across DIAN lines proportionally and assigns the rounding
   *     remainder to the last item so line totals match order.totalCop - order.tipCop to the peso.
   * ES: Prorratea el descuento global de la comanda entre las líneas DIAN asignando el residuo de redondeo
   *     al último ítem para que la suma fiscal cuadre al peso exacto con el subtotal neto.
   */
  private buildAllocatedLines(order: {
    discountCop: number;
    items: {
      status: string;
      quantity: number;
      totalPriceCop: number;
      product: { id: string; name: string };
    }[];
  }): MatiasLineInput[] {
    const activeItems = order.items.filter((i) => i.status !== "VOIDED" && i.quantity > 0);
    const grossSum = activeItems.reduce((s, i) => s + i.totalPriceCop, 0);
    if (grossSum <= 0) return [];

    let remainingDiscount = Math.min(order.discountCop, grossSum);
    return activeItems.map((it, idx) => {
      let itemDiscount = 0;
      if (remainingDiscount > 0) {
        if (idx === activeItems.length - 1) {
          itemDiscount = remainingDiscount;
        } else {
          itemDiscount = Math.min(
            remainingDiscount,
            Math.round((it.totalPriceCop / grossSum) * order.discountCop),
          );
          remainingDiscount -= itemDiscount;
        }
      }
      return {
        code: it.product.id.slice(-8),
        description: it.product.name,
        quantity: it.quantity,
        grossTotalCop: Math.max(0, it.totalPriceCop - itemDiscount),
      };
    });
  }

  private extractDocSequence(dianNumber: string): number {
    const parts = dianNumber.split("-");
    const num = Number(parts[parts.length - 1]);
    return Number.isFinite(num) && num > 0 ? num : 1;
  }

  async syncOrderToDian(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: { include: { product: { select: { id: true, name: true } } } },
        payments: true,
        customer: true,
      },
    });
    if (!order || order.status !== "PAID") return;
    if (order.dianStatus === "ISSUED") return;

    const ctx = await this.resolveEffectiveConfig(order.tenantId, order.branchId);
    if (!ctx.enabled) return;

    if (!ctx.config) {
      const updated = await this.prisma.order.update({
        where: { id: order.id },
        data: {
          dianStatus: "FAILED",
          dianError:
            "Configuración DIAN incompleta (verifica NIT, prefijo, resolución y API Key en Super-Admin)",
        },
      });
      this.emitDianUpdate(updated);
      return;
    }

    const lines = this.buildAllocatedLines(order);
    if (lines.length === 0) {
      const skipped = await this.prisma.order.update({
        where: { id: order.id },
        data: { dianStatus: "NOT_APPLICABLE", dianError: "Pedido sin líneas gravables" },
      });
      this.emitDianUpdate(skipped);
      return;
    }

    // Step 1: Reserve consecutive atomically ONLY if this order doesn't already have one
    let dianNumber = order.dianNumber;
    let docSeq = dianNumber ? this.extractDocSequence(dianNumber) : 0;

    if (!dianNumber) {
      try {
        const reserved = await this.prisma.$transaction(async (tx) => {
          await lockOrderRow(tx, order.id);
          const lockedOrder = await tx.order.findUnique({
            where: { id: order.id },
            select: { dianNumber: true, dianStatus: true },
          });
          if (lockedOrder?.dianStatus === "ISSUED") {
            return {
              alreadyIssued: true,
              formatted: lockedOrder.dianNumber ?? "",
              assigned: 0,
            };
          }
          if (lockedOrder?.dianNumber) {
            return {
              alreadyIssued: false,
              formatted: lockedOrder.dianNumber,
              assigned: this.extractDocSequence(lockedOrder.dianNumber),
            };
          }

          if (ctx.sequenceScope === "BRANCH") {
            const b = await tx.branch.update({
              where: { id: order.branchId },
              data: { dianNextNumber: { increment: 1 } },
              select: { dianNextNumber: true, dianRangeTo: true },
            });
            const assigned = b.dianNextNumber - 1;
            if (b.dianRangeTo && assigned > b.dianRangeTo) {
              throw new Error(`Se superó el rango autorizado DIAN (máximo ${b.dianRangeTo})`);
            }
            const formatted = `${ctx.prefix}-${assigned}`;
            await tx.order.update({
              where: { id: order.id },
              data: { dianNumber: formatted, dianStatus: "PENDING", dianError: null },
            });
            return { alreadyIssued: false, formatted, assigned };
          } else {
            const t = await tx.tenant.update({
              where: { id: order.tenantId },
              data: { dianNextNumber: { increment: 1 } },
              select: { dianNextNumber: true, dianRangeTo: true },
            });
            const assigned = t.dianNextNumber - 1;
            if (t.dianRangeTo && assigned > t.dianRangeTo) {
              throw new Error(`Se superó el rango autorizado DIAN (máximo ${t.dianRangeTo})`);
            }
            const formatted = `${ctx.prefix}-${assigned}`;
            await tx.order.update({
              where: { id: order.id },
              data: { dianNumber: formatted, dianStatus: "PENDING", dianError: null },
            });
            return { alreadyIssued: false, formatted, assigned };
          }
        });
        if (reserved.alreadyIssued) return;
        dianNumber = reserved.formatted;
        docSeq = reserved.assigned;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Error reservando consecutivo DIAN";
        const failed = await this.prisma.order.update({
          where: { id: order.id },
          data: { dianStatus: "FAILED", dianError: msg },
        });
        this.emitDianUpdate(failed);
        return;
      }
    } else {
      // EN: Query MATIAS with the already-assigned consecutive before retrying so network-timed-out
      //     invoices that actually succeeded remotely are reconciled instead of rejected as duplicates.
      // ES: Consulta MATIAS con el consecutivo ya reservado antes de reintentar, reconciliando facturas
      //     cuya respuesta expiró por red pero sí quedaron emitidas remotamente.
      const existingStatus = await this.matias.getDocumentStatus(
        ctx.config,
        ctx.prefix,
        String(docSeq),
      );
      if (existingStatus?.state === "ISSUED" && existingStatus.cude) {
        const issued = await this.prisma.order.update({
          where: { id: order.id },
          data: {
            dianStatus: "ISSUED",
            dianCude: existingStatus.cude,
            dianQrCode: existingStatus.qrCode,
            dianIssuedAt: new Date(),
            dianError: null,
          },
        });
        this.emitDianUpdate(issued);
        return;
      }
    }

    const result = await this.matias.issuePosInvoice(ctx.config, {
      documentNumber: docSeq,
      issuedAt: order.closedAt ?? new Date(),
      lines,
      payments: order.payments.map((p) => ({
        method: p.method,
        amountCop: p.amountCop,
      })),
      tipCop: order.tipCop,
      discountCop: order.discountCop,
      orderNumber: order.orderNumber,
      customer: order.customer
        ? {
            docType: (order.customer.docType as "CC" | "NIT" | "CE" | "PASAPORTE") || "CC",
            docNumber: order.customer.docNumber,
            name: order.customer.name,
            email: order.customer.email,
            phone: order.customer.phone,
            address: order.customer.address,
          }
        : null,
    });

    if (result.state === "ISSUED") {
      const issued = await this.prisma.order.update({
        where: { id: order.id },
        data: {
          dianStatus: "ISSUED",
          dianCude: result.cude,
          dianQrCode: result.qrCode,
          dianIssuedAt: new Date(),
          dianError: null,
        },
      });
      this.emitDianUpdate(issued);
      return;
    }

    if (result.state === "PENDING_VALIDATION" || result.state === "RETRY") {
      const retried = await this.prisma.order.update({
        where: { id: order.id },
        data: {
          dianStatus: "RETRY",
          dianRetryCount: { increment: 1 },
          dianError: result.message.slice(0, 500),
          dianCude: result.cude ?? undefined,
          dianQrCode: result.qrCode ?? undefined,
        },
      });
      this.emitDianUpdate(retried);
      return;
    }

    const failed = await this.prisma.order.update({
      where: { id: order.id },
      data: {
        dianStatus: "FAILED",
        dianRetryCount: { increment: 1 },
        dianError: result.message.slice(0, 500),
      },
    });
    this.emitDianUpdate(failed);
  }

  private emitDianUpdate(order: {
    id: string;
    tenantId: string;
    branchId: string;
    dianStatus: string;
    dianNumber: string | null;
    dianCude: string | null;
    dianQrCode: string | null;
    dianError: string | null;
  }) {
    this.realtime.emitToBranch(order.tenantId, order.branchId, SOCKET_EVENTS.DIAN_UPDATED, {
      orderId: order.id,
      dianStatus: order.dianStatus,
      dianNumber: order.dianNumber,
      dianCude: order.dianCude,
      dianQrCode: order.dianQrCode,
      dianError: order.dianError,
    });
  }

  async processRetryQueue(): Promise<void> {
    if (this.isSweeping) return;
    this.isSweeping = true;
    try {
      const stalePendingCutoff = new Date(Date.now() - 2 * 60 * 1000);
      const pending = await this.prisma.order.findMany({
        where: {
          status: "PAID",
          dianRetryCount: { lt: 5 },
          OR: [
            { dianStatus: "RETRY" },
            { dianStatus: "PENDING", updatedAt: { lt: stalePendingCutoff } },
          ],
        },
        orderBy: { closedAt: "asc" },
        take: 10,
        select: { id: true },
      });
      for (const item of pending) {
        await this.syncOrderToDian(item.id);
      }
    } catch (err) {
      console.error("[DianService] Error procesando cola de reintentos", err);
    } finally {
      this.isSweeping = false;
    }
  }

  async getStatus(tenantId: string, branchId: string) {
    const [ctx, pendingCount, failedCount] = await Promise.all([
      this.resolveEffectiveConfig(tenantId, branchId),
      this.prisma.order.count({
        where: { tenantId, branchId, dianStatus: { in: ["PENDING", "RETRY"] } },
      }),
      this.prisma.order.count({
        where: { tenantId, branchId, dianStatus: "FAILED" },
      }),
    ]);

    return {
      enabled: ctx.enabled,
      configured: Boolean(ctx.config),
      environment: ctx.config?.environment ?? "SANDBOX",
      prefix: ctx.prefix,
      legalName: ctx.config?.legalName ?? null,
      nit: ctx.config?.nit ?? null,
      taxType: ctx.config?.taxType ?? "ICO",
      taxRate: ctx.config?.taxRate ?? 8,
      pendingCount,
      failedCount,
    };
  }

  async listOrders(tenantId: string, branchId: string, status?: string) {
    const where: {
      tenantId: string;
      branchId: string;
      status: "PAID";
      dianStatus?: string;
    } = {
      tenantId,
      branchId,
      status: "PAID",
    };
    if (status && status !== "ALL") {
      where.dianStatus = status;
    }

    return this.prisma.order.findMany({
      where,
      orderBy: { closedAt: "desc" },
      take: 50,
      select: {
        id: true,
        orderNumber: true,
        totalCop: true,
        tipCop: true,
        closedAt: true,
        dianStatus: true,
        dianNumber: true,
        dianCude: true,
        dianQrCode: true,
        dianIssuedAt: true,
        dianError: true,
        dianRetryCount: true,
        dianCreditNoteNumber: true,
        dianCreditNoteCude: true,
        customer: {
          select: { id: true, docType: true, docNumber: true, name: true, email: true },
        },
        table: { select: { name: true } },
      },
    });
  }

  async retryOrder(tenantId: string, branchId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, branchId, status: "PAID" },
    });
    if (!order) throw new NotFoundException("Factura o comanda no encontrada");
    if (order.dianStatus === "ISSUED") {
      return order;
    }

    await this.syncOrderToDian(order.id);
    return this.prisma.order.findFirst({ where: { id: order.id, tenantId, branchId } });
  }

  async issueCreditNote(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
    reason: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, branchId, status: "PAID" },
      include: {
        items: { include: { product: { select: { id: true, name: true } } } },
        customer: true,
      },
    });
    if (!order) throw new NotFoundException("Documento fiscal no encontrado");
    if (order.dianStatus !== "ISSUED" || !order.dianCude || !order.dianNumber) {
      throw new BadRequestException("Solo se puede emitir Nota Crédito sobre facturas emitidas ante DIAN");
    }
    if (order.dianCreditNoteCude) {
      throw new BadRequestException("Esta factura ya tiene una Nota Crédito emitida");
    }

    const ctx = await this.resolveEffectiveConfig(tenantId, branchId);
    if (!ctx.enabled || !ctx.config) {
      throw new BadRequestException("Configuración DIAN incompleta en esta sede");
    }

    // EN: Atomic "PENDING" sentinel prevents concurrent duplicate Credit Notes to MATIAS on double-click.
    // ES: El centinela atómico "PENDING" evita emitir Notas Crédito duplicadas ante MATIAS por doble clic concurrente.
    const lockGuard = await this.prisma.order.updateMany({
      where: {
        id: order.id,
        tenantId,
        branchId,
        dianStatus: "ISSUED",
        dianCreditNoteCude: null,
      },
      data: { dianCreditNoteCude: "PENDING" },
    });
    if (lockGuard.count === 0) {
      throw new BadRequestException("Esta factura ya tiene una Nota Crédito emitida o en proceso");
    }

    const lines = this.buildAllocatedLines(order);
    const ncSeq = this.extractDocSequence(order.dianNumber);

    let result;
    try {
      result = await this.matias.issueCreditNote(ctx.config, {
        creditNoteNumber: ncSeq,
        originalNumber: order.dianNumber,
        originalCude: order.dianCude,
        originalIssuedAt: order.dianIssuedAt ?? order.closedAt ?? new Date(),
        reason,
        lines,
        customer: order.customer
          ? {
              docType: (order.customer.docType as "CC" | "NIT" | "CE" | "PASAPORTE") || "CC",
              docNumber: order.customer.docNumber,
              name: order.customer.name,
              email: order.customer.email,
              phone: order.customer.phone,
              address: order.customer.address,
            }
          : null,
      });

      if (result.state !== "ISSUED") {
        throw new BadRequestException(`No se pudo emitir la Nota Crédito ante DIAN: ${result.message}`);
      }
    } catch (err) {
      await this.prisma.order.updateMany({
        where: { id: order.id, dianCreditNoteCude: "PENDING" },
        data: { dianCreditNoteCude: null },
      });
      throw err;
    }

    const ncNumber = `NC-${ncSeq}`;
    const updated = await this.prisma.order.update({
      where: { id: order.id },
      data: {
        dianCreditNoteNumber: ncNumber,
        dianCreditNoteCude: result.cude ?? result.message,
      },
    });
    this.emitDianUpdate(updated);

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "DIAN_CREDIT_NOTE_ISSUED",
      entity: "Order",
      entityId: order.id,
      metadata: {
        dianNumber: order.dianNumber,
        creditNoteNumber: ncNumber,
        creditNoteCude: result.cude,
        reason,
      },
    });

    return updated;
  }
}
