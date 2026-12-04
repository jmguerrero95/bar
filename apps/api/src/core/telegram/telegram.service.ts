import { BadRequestException, ForbiddenException, Injectable, Logger, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SOCKET_EVENTS } from "@app/shared";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { decryptSecret, encryptSecret, maskSecret } from "../dian/crypto.util";
import { getDataEncryptionKey } from "../config/env-security.util";
import { escapeHtml, TelegramClient } from "./telegram.client";
import type {
  TestTelegramMessageDto,
  UpdateTelegramConfigDto,
} from "./telegram.dto";

export interface ResolvedTelegramConfig {
  tenantName: string;
  branchName: string;
  botToken: string;
  chatId: string;
  alertOnShortage: boolean;
  alertOnDiscounts: boolean;
  alertOnVoids: boolean;
  alertOnVipWaive: boolean;
  discountThresholdPct: number;
  voidThresholdCop: number;
}

@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: TelegramClient,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private getEncryptionKey(): string {
    return getDataEncryptionKey(this.config, "TELEGRAM_ENCRYPTION_KEY");
  }

  private formatCop(amount: number): string {
    return `$ ${Math.round(amount).toLocaleString("es-CO")}`;
  }

  private colombiaTimestamp(): string {
    return new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date());
  }

  private safeDecrypt(token: string | null | undefined): string {
    if (!token) return "";
    try {
      return decryptSecret(token, this.getEncryptionKey());
    } catch {
      return "";
    }
  }

  async resolveEffectiveConfig(
    tenantId: string,
    branchId: string,
  ): Promise<ResolvedTelegramConfig | null> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      include: {
        tenant: {
          select: {
            name: true,
            telegramEnabled: true,
            telegramBotToken: true,
            telegramChatId: true,
            telegramAlertOnShortage: true,
            telegramAlertOnDiscounts: true,
            telegramAlertOnVoids: true,
            telegramAlertOnVipWaive: true,
            telegramDiscountThresholdPct: true,
            telegramVoidThresholdCop: true,
          },
        },
      },
    });
    if (!branch) return null;

    const useBranch =
      branch.telegramEnabled &&
      Boolean(branch.telegramBotToken) &&
      Boolean(branch.telegramChatId);

    const source = useBranch ? branch : branch.tenant;
    if (!source.telegramEnabled || !source.telegramBotToken || !source.telegramChatId) {
      return null;
    }

    const botToken = this.safeDecrypt(source.telegramBotToken);
    if (!botToken) return null;

    return {
      tenantName: branch.tenant.name,
      branchName: branch.name,
      botToken,
      chatId: source.telegramChatId,
      alertOnShortage: source.telegramAlertOnShortage,
      alertOnDiscounts: source.telegramAlertOnDiscounts,
      alertOnVoids: source.telegramAlertOnVoids,
      alertOnVipWaive: source.telegramAlertOnVipWaive,
      discountThresholdPct: source.telegramDiscountThresholdPct,
      voidThresholdCop: source.telegramVoidThresholdCop,
    };
  }

  async getConfig(tenantId: string, branchId: string) {
    const [branch, activeBranchCount] = await Promise.all([
      this.prisma.branch.findFirst({
        where: { id: branchId, tenantId },
        include: { tenant: true },
      }),
      this.prisma.branch.count({ where: { tenantId, isActive: true } }),
    ]);
    if (!branch) throw new BadRequestException("Sede inválida");

    const branchOverrideActive = Boolean(branch.telegramEnabled);
    const source = branchOverrideActive ? branch : branch.tenant;
    const key = this.getEncryptionKey();

    return {
      scope: branchOverrideActive ? ("BRANCH" as const) : ("TENANT" as const),
      isMultiBranch: activeBranchCount > 1,
      branchName: branch.name,
      tenantName: branch.tenant.name,
      telegramEnabled: source.telegramEnabled,
      effectiveEnabled:
        source.telegramEnabled &&
        Boolean(source.telegramBotToken) &&
        Boolean(source.telegramChatId),
      hasBotToken: Boolean(source.telegramBotToken),
      botTokenMasked: maskSecret(source.telegramBotToken, key),
      telegramChatId: source.telegramChatId ?? "",
      telegramAlertOnShortage: source.telegramAlertOnShortage,
      telegramAlertOnDiscounts: source.telegramAlertOnDiscounts,
      telegramAlertOnVoids: source.telegramAlertOnVoids,
      telegramAlertOnVipWaive: source.telegramAlertOnVipWaive,
      telegramDiscountThresholdPct: source.telegramDiscountThresholdPct,
      telegramVoidThresholdCop: source.telegramVoidThresholdCop,
    };
  }

  async updateConfig(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: UpdateTelegramConfigDto,
    actorAllBranches = true,
  ) {
    const targetScope = dto.scope === "BRANCH" ? "BRANCH" : "TENANT";
    if (targetScope === "TENANT" && !actorAllBranches) {
      throw new ForbiddenException(
        "Solo el administrador con acceso global puede modificar las alertas de todo el local",
      );
    }
    const key = this.getEncryptionKey();

    const currentRecord =
      targetScope === "BRANCH"
        ? await this.prisma.branch.findFirst({
            where: { id: branchId, tenantId },
            select: { telegramBotToken: true },
          })
        : await this.prisma.tenant.findUnique({
            where: { id: tenantId },
            select: { telegramBotToken: true },
          });

    let nextEncryptedToken = currentRecord?.telegramBotToken ?? null;
    if (dto.telegramBotToken !== undefined) {
      if (dto.telegramBotToken === null || dto.telegramBotToken.trim() === "") {
        nextEncryptedToken = null;
      } else if (!dto.telegramBotToken.includes("••••")) {
        nextEncryptedToken = encryptSecret(dto.telegramBotToken.trim(), key);
      }
    }

    const data = {
      telegramEnabled: dto.telegramEnabled,
      telegramBotToken: nextEncryptedToken,
      telegramChatId: dto.telegramChatId?.trim() || null,
      telegramAlertOnShortage: dto.telegramAlertOnShortage,
      telegramAlertOnDiscounts: dto.telegramAlertOnDiscounts,
      telegramAlertOnVoids: dto.telegramAlertOnVoids,
      telegramAlertOnVipWaive: dto.telegramAlertOnVipWaive,
      telegramDiscountThresholdPct: dto.telegramDiscountThresholdPct,
      telegramVoidThresholdCop: dto.telegramVoidThresholdCop,
    };

    if (targetScope === "BRANCH") {
      await this.prisma.branch.updateMany({
        where: { id: branchId, tenantId },
        data,
      });
    } else {
      await this.prisma.tenant.update({
        where: { id: tenantId },
        data,
      });
    }

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "TELEGRAM_CONFIG_UPDATED",
      entity: targetScope === "BRANCH" ? "Branch" : "Tenant",
      entityId: targetScope === "BRANCH" ? branchId : tenantId,
      metadata: {
        scope: targetScope,
        telegramEnabled: dto.telegramEnabled,
        telegramAlertOnShortage: dto.telegramAlertOnShortage,
        telegramAlertOnDiscounts: dto.telegramAlertOnDiscounts,
        telegramAlertOnVoids: dto.telegramAlertOnVoids,
        telegramAlertOnVipWaive: dto.telegramAlertOnVipWaive,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TELEGRAM_STATUS, {
      enabled: dto.telegramEnabled && Boolean(nextEncryptedToken) && Boolean(data.telegramChatId),
    });

    return this.getConfig(tenantId, branchId);
  }

  async sendTest(
    tenantId: string,
    branchId: string,
    dto: TestTelegramMessageDto,
  ) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      include: { tenant: true },
    });
    if (!branch) throw new BadRequestException("Sede inválida");

    const source = dto.scope === "BRANCH" ? branch : branch.tenant;
    const rawTokenInput = dto.telegramBotToken?.trim();
    const resolvedToken =
      rawTokenInput && !rawTokenInput.includes("••••")
        ? rawTokenInput
        : this.safeDecrypt(source.telegramBotToken ?? branch.tenant.telegramBotToken);
    const resolvedChatId =
      dto.telegramChatId?.trim() ||
      source.telegramChatId ||
      branch.tenant.telegramChatId ||
      "";

    if (!resolvedToken || !resolvedChatId) {
      return {
        ok: false,
        message: "Ingresa el Token del Bot y el Chat ID antes de probar la conexión",
      };
    }

    return this.client.testConnection(
      resolvedToken,
      resolvedChatId,
      `${branch.tenant.name} · ${branch.name}`,
    );
  }

  private dispatchAsync(
    tenantId: string,
    branchId: string,
    buildMessage: (cfg: ResolvedTelegramConfig) => string | null,
  ) {
    setImmediate(() => {
      void (async () => {
        try {
          const cfg = await this.resolveEffectiveConfig(tenantId, branchId);
          if (!cfg) return;
          const text = buildMessage(cfg);
          if (!text) return;
          await this.client.sendMessage(cfg.botToken, cfg.chatId, text, "HTML");
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.logger.warn(`Error despachando alerta Telegram: ${msg}`);
        }
      })();
    });
  }

  notifyCashShortage(
    tenantId: string,
    branchId: string,
    payload: {
      registerName: string;
      cashierName: string;
      expectedCop: number;
      countedCop: number;
      differenceCop: number;
    },
  ) {
    this.dispatchAsync(tenantId, branchId, (cfg) => {
      if (!cfg.alertOnShortage) return null;
      return [
        `<b>🚨 ALERTA CAJA CIEGA · FALTANTE DETECTADO</b>`,
        `🏢 <b>Local:</b> ${escapeHtml(cfg.tenantName)} · ${escapeHtml(cfg.branchName)}`,
        `💵 <b>Caja:</b> ${escapeHtml(payload.registerName)}`,
        `👤 <b>Cajero:</b> ${escapeHtml(payload.cashierName)}`,
        `📊 <b>Esperado:</b> ${escapeHtml(this.formatCop(payload.expectedCop))}`,
        `🧾 <b>Declarado:</b> ${escapeHtml(this.formatCop(payload.countedCop))}`,
        `🔻 <b>Descuadre:</b> <b>${escapeHtml(this.formatCop(payload.differenceCop))}</b>`,
        `🕒 ${escapeHtml(this.colombiaTimestamp())}`,
      ].join("\n");
    });
  }

  notifyBottleShortage(
    tenantId: string,
    branchId: string,
    payload: {
      shiftId: string;
      items: {
        productName: string;
        expected: number;
        counted: number;
        lossCostCop: number;
        lossSaleCop: number;
      }[];
    },
  ) {
    this.dispatchAsync(tenantId, branchId, (cfg) => {
      if (!cfg.alertOnShortage || payload.items.length === 0) return null;
      const lines = payload.items.slice(0, 8).map((item) => {
        const diff = item.counted - item.expected;
        return `• ${escapeHtml(item.productName)}: esp ${item.expected} / cont ${item.counted} (<b>${diff}</b> · Pérdida venta ${escapeHtml(this.formatCop(Math.abs(item.lossSaleCop)))})`;
      });
      return [
        `<b>🍾 ALERTA CONTEO CIEGO DE BOTELLAS</b>`,
        `🏢 <b>Local:</b> ${escapeHtml(cfg.tenantName)} · ${escapeHtml(cfg.branchName)}`,
        ...lines,
        `🕒 ${escapeHtml(this.colombiaTimestamp())}`,
      ].join("\n");
    });
  }

  notifyDiscountApplied(
    tenantId: string,
    branchId: string,
    payload: {
      orderNumber: number;
      tableName: string;
      waiterName: string;
      authorizedByName: string;
      discountCop: number;
      subtotalCop?: number;
      reason: string;
    },
  ) {
    this.dispatchAsync(tenantId, branchId, (cfg) => {
      if (!cfg.alertOnDiscounts) return null;
      const pct =
        payload.subtotalCop && payload.subtotalCop > 0
          ? Math.round((payload.discountCop / payload.subtotalCop) * 100)
          : 100;
      if (pct < cfg.discountThresholdPct && pct < 100) return null;

      return [
        `<b>🏷️ ALERTA DESCUENTO / CORTESÍA</b>`,
        `🏢 <b>Local:</b> ${escapeHtml(cfg.tenantName)} · ${escapeHtml(cfg.branchName)}`,
        `🪑 <b>Comanda:</b> #${payload.orderNumber} (${escapeHtml(payload.tableName)})`,
        `💸 <b>Descuento:</b> <b>${escapeHtml(this.formatCop(payload.discountCop))}</b> (${pct}%)`,
        `📝 <b>Motivo:</b> ${escapeHtml(payload.reason)}`,
        `🔐 <b>Autorizó:</b> ${escapeHtml(payload.authorizedByName)}${payload.waiterName ? ` (solicitó ${escapeHtml(payload.waiterName)})` : ""}`,
        `🕒 ${escapeHtml(this.colombiaTimestamp())}`,
      ].join("\n");
    });
  }

  notifyItemVoided(
    tenantId: string,
    branchId: string,
    payload: {
      orderNumber: number;
      tableName: string;
      productName: string;
      quantity: number;
      amountCop: number;
      reason: string;
      authorizedByName: string;
    },
  ) {
    this.dispatchAsync(tenantId, branchId, (cfg) => {
      if (!cfg.alertOnVoids) return null;
      if (payload.amountCop < cfg.voidThresholdCop) return null;

      return [
        `<b>🛑 ALERTA ANULACIÓN DE ÍTEM</b>`,
        `🏢 <b>Local:</b> ${escapeHtml(cfg.tenantName)} · ${escapeHtml(cfg.branchName)}`,
        `🪑 <b>Comanda:</b> #${payload.orderNumber} (${escapeHtml(payload.tableName)})`,
        `🥃 <b>Producto:</b> ${payload.quantity}× ${escapeHtml(payload.productName)}`,
        `💰 <b>Monto anulado:</b> <b>${escapeHtml(this.formatCop(payload.amountCop))}</b>`,
        `📝 <b>Motivo:</b> ${escapeHtml(payload.reason)}`,
        `🔐 <b>Autorizó:</b> ${escapeHtml(payload.authorizedByName)}`,
        `🕒 ${escapeHtml(this.colombiaTimestamp())}`,
      ].join("\n");
    });
  }

  notifyVipWaived(
    tenantId: string,
    branchId: string,
    payload: {
      orderNumber: number;
      tableName: string;
      previousMin: number;
      adjustedMin: number;
      reason: string;
      authorizedByName: string;
    },
  ) {
    this.dispatchAsync(tenantId, branchId, (cfg) => {
      if (!cfg.alertOnVipWaive) return null;

      return [
        `<b>👑 ALERTA EXONERACIÓN PALCO VIP</b>`,
        `🏢 <b>Local:</b> ${escapeHtml(cfg.tenantName)} · ${escapeHtml(cfg.branchName)}`,
        `🥂 <b>Mesa / Palco:</b> ${escapeHtml(payload.tableName)} (Comanda #${payload.orderNumber})`,
        `📉 <b>Meta original:</b> ${escapeHtml(this.formatCop(payload.previousMin))}`,
        `✅ <b>Ajustada a:</b> ${escapeHtml(this.formatCop(payload.adjustedMin))}`,
        `📝 <b>Motivo:</b> ${escapeHtml(payload.reason)}`,
        `🔐 <b>Autorizó:</b> ${escapeHtml(payload.authorizedByName)}`,
        `🕒 ${escapeHtml(this.colombiaTimestamp())}`,
      ].join("\n");
    });
  }

  async sendTalentReminder(
    tenantId: string,
    branchId: string,
    payload: {
      artistName: string;
      category: string;
      eventName?: string | null;
      startsAt: Date;
      soundcheckAt?: Date | null;
      agreedFeeCop: number;
      paidCop: number;
      contactName?: string | null;
      contactPhone?: string | null;
      managerName?: string | null;
    },
  ): Promise<{ ok: boolean; message: string }> {
    const cfg = await this.resolveEffectiveConfig(tenantId, branchId);
    if (!cfg) {
      return {
        ok: false,
        message: "Telegram no está configurado o habilitado para esta sede",
      };
    }

    const fmtDt = (d: Date) =>
      new Intl.DateTimeFormat("es-CO", {
        timeZone: "America/Bogota",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(d);

    const pendingCop = Math.max(0, payload.agreedFeeCop - payload.paidCop);
    const lines = [
      `<b>🎧 RECORDATORIO DE ARTISTA / SHOW</b>`,
      `🏢 <b>Sede:</b> ${escapeHtml(cfg.tenantName)} · ${escapeHtml(cfg.branchName)}`,
      ...(payload.eventName
        ? [`🎉 <b>Evento:</b> ${escapeHtml(payload.eventName)}`]
        : []),
      `🎤 <b>Artista:</b> ${escapeHtml(payload.artistName)} (${escapeHtml(payload.category)})`,
      `🗓️ <b>Presentación:</b> ${escapeHtml(fmtDt(payload.startsAt))}`,
      ...(payload.soundcheckAt
        ? [`🔊 <b>Soundcheck:</b> ${escapeHtml(fmtDt(payload.soundcheckAt))}`]
        : []),
      `💵 <b>Acordado:</b> ${escapeHtml(this.formatCop(payload.agreedFeeCop))} · <b>Abonado:</b> ${escapeHtml(this.formatCop(payload.paidCop))}`,
      `📌 <b>Saldo pendiente:</b> <b>${escapeHtml(this.formatCop(pendingCop))}</b>`,
      ...(payload.contactName || payload.contactPhone
        ? [
            `📞 <b>Contacto:</b> ${escapeHtml(payload.contactName ?? "")} ${escapeHtml(payload.contactPhone ?? "")}`.trim(),
          ]
        : []),
      ...(payload.managerName
        ? [`👤 <b>Encargado interno:</b> ${escapeHtml(payload.managerName)}`]
        : []),
    ];

    try {
      await this.client.sendMessage(cfg.botToken, cfg.chatId, lines.join("\n"), "HTML");
      return { ok: true, message: "Recordatorio enviado al grupo de Telegram" };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Error enviando por Telegram",
      };
    }
  }
}
