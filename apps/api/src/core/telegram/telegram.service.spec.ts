import { describe, expect, it, vi } from "vitest";
import { TelegramService } from "./telegram.service";
import type { TelegramClient } from "./telegram.client";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuditService } from "../audit/audit.service";
import type { RealtimeGateway } from "../realtime/realtime.gateway";

const flushImmediate = () =>
  new Promise<void>((resolve) => {
    setImmediate(() => setImmediate(resolve));
  });

function makeService(opts: {
  sendMessageMock?: ReturnType<typeof vi.fn>;
  branchConfig?: Record<string, unknown>;
} = {}) {
  const sendMessage =
    opts.sendMessageMock ?? vi.fn().mockResolvedValue({ ok: true });

  const prisma = {
    branch: {
      findFirst: vi.fn().mockResolvedValue(
        opts.branchConfig ?? {
          id: "branch-1",
          name: "Sede Principal",
          telegramEnabled: false,
          telegramBotToken: null,
          telegramChatId: null,
          telegramAlertOnShortage: true,
          telegramAlertOnDiscounts: true,
          telegramAlertOnVoids: true,
          telegramAlertOnVipWaive: true,
          telegramDiscountThresholdPct: 15,
          telegramVoidThresholdCop: 30000,
          tenant: {
            name: "La 33 Tomadero",
            telegramEnabled: true,
            telegramBotToken: "123456:BOT_TOKEN",
            telegramChatId: "-100987654",
            telegramAlertOnShortage: true,
            telegramAlertOnDiscounts: true,
            telegramAlertOnVoids: true,
            telegramAlertOnVipWaive: true,
            telegramDiscountThresholdPct: 15,
            telegramVoidThresholdCop: 30000,
          },
        },
      ),
    },
  };

  const client = { sendMessage, testConnection: vi.fn() };
  const audit = { log: vi.fn().mockResolvedValue(undefined) };
  const realtime = { emitToBranch: vi.fn() };

  const service = new TelegramService(
    prisma as unknown as PrismaService,
    client as unknown as TelegramClient,
    audit as unknown as AuditService,
    realtime as unknown as RealtimeGateway,
  );

  return { service, sendMessage, prisma };
}

describe("TelegramService", () => {
  it("dispatches blind cash & bottle shortage notifications via Telegram client", async () => {
    const { service, sendMessage } = makeService();

    service.notifyCashShortage("tenant-1", "branch-1", {
      registerName: "Caja Principal",
      cashierName: "Cajero 1",
      expectedCop: 500000,
      countedCop: 450000,
      differenceCop: -50000,
    });
    service.notifyBottleShortage("tenant-1", "branch-1", {
      shiftId: "shift-1",
      items: [
        {
          productName: "Ron Caldas 750ml",
          expected: 10,
          counted: 9,
          lossCostCop: 35000,
          lossSaleCop: 85000,
        },
      ],
    });

    await flushImmediate();

    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage.mock.calls[0][2]).toContain("FALTANTE DETECTADO");
    expect(sendMessage.mock.calls[0][2]).toContain("Caja Principal");
    expect(sendMessage.mock.calls[1][2]).toContain("CONTEO CIEGO DE BOTELLAS");
    expect(sendMessage.mock.calls[1][2]).toContain("Ron Caldas 750ml");
  });

  it("respects discount & void thresholds and fires VIP waive alerts", async () => {
    const { service, sendMessage } = makeService();

    // Below 15% threshold -> ignored
    service.notifyDiscountApplied("tenant-1", "branch-1", {
      orderNumber: 1,
      tableName: "Mesa 1",
      waiterName: "Mesero 1",
      authorizedByName: "Dueño",
      discountCop: 10000,
      subtotalCop: 100000,
      reason: "Ajuste menor",
    });

    // Above 15% threshold -> sent
    service.notifyDiscountApplied("tenant-1", "branch-1", {
      orderNumber: 2,
      tableName: "Mesa 2",
      waiterName: "Mesero 1",
      authorizedByName: "Dueño",
      discountCop: 25000,
      subtotalCop: 100000,
      reason: "Cortesía VIP",
    });

    // Below 30.000 void threshold -> ignored
    service.notifyItemVoided("tenant-1", "branch-1", {
      orderNumber: 3,
      tableName: "Mesa 3",
      productName: "Cerveza Poker",
      quantity: 1,
      amountCop: 6000,
      reason: "Error de digitación",
      authorizedByName: "Dueño",
    });

    // VIP waive -> sent
    service.notifyVipWaived("tenant-1", "branch-1", {
      orderNumber: 4,
      tableName: "Palco VIP 1",
      previousMin: 1500000,
      adjustedMin: 900000,
      reason: "Acuerdo gerencia",
      authorizedByName: "Dueño",
    });

    await flushImmediate();

    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage.mock.calls[0][2]).toContain("DESCUENTO / CORTESÍA");
    expect(sendMessage.mock.calls[1][2]).toContain("EXONERACIÓN PALCO VIP");
  });

  it("captures Telegram network/API rejections without throwing unhandled errors", async () => {
    const failingSend = vi
      .fn()
      .mockRejectedValue(new Error("Telegram timeout"));
    const { service } = makeService({ sendMessageMock: failingSend });

    expect(() =>
      service.notifyCashShortage("tenant-1", "branch-1", {
        registerName: "Caja 1",
        cashierName: "Cajero 1",
        expectedCop: 100000,
        countedCop: 80000,
        differenceCop: -20000,
      }),
    ).not.toThrow();

    await flushImmediate();
    expect(failingSend).toHaveBeenCalledTimes(1);
  });
});
