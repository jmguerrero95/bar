import { describe, expect, it } from "vitest";
import {
  buildEscPosBuffer,
  renderEscPosPreview,
  type PrintJobDispatch,
} from "./escpos";

function baseJob(overrides: Partial<PrintJobDispatch> = {}): PrintJobDispatch {
  return {
    jobId: "job-1",
    kind: "TEST",
    printer: {
      id: "pr-1",
      name: "Caja EPSON",
      type: "NETWORK",
      host: "192.168.1.50",
      port: 9100,
      widthMm: 80,
      openCashDrawer: false,
    },
    payload: {
      tenantName: "La Rockola",
      branchName: "Sede Poblado",
      printerName: "Caja EPSON",
      timestamp: "2026-12-03T15:00:00.000Z",
    },
    ...overrides,
  };
}

describe("ESC/POS generator", () => {
  it("incluye comando de inicialización ESC @, corte parcial y acentos CP858", () => {
    const buf = buildEscPosBuffer(baseJob());

    // Starts with ESC @ (0x1B 0x40)
    expect(buf[0]).toBe(0x1b);
    expect(buf[1]).toBe(0x40);
    // Contains partial cut GS V 66 0
    expect(buf.includes(Buffer.from([0x1d, 0x56, 66, 0]))).toBe(true);
    // Contains CP858 ñ (0xA4)
    expect(buf.includes(0xa4)).toBe(true);
  });

  it("envía pulso de cajón ESC p solo cuando openCashDrawer es true en RECIBO / Z / TEST", () => {
    const withoutDrawer = buildEscPosBuffer(
      baseJob({
        kind: "RECEIPT",
        printer: { ...baseJob().printer, openCashDrawer: false },
      }),
    );
    const withDrawer = buildEscPosBuffer(
      baseJob({
        kind: "RECEIPT",
        printer: { ...baseJob().printer, openCashDrawer: true },
      }),
    );
    const precheck = buildEscPosBuffer(
      baseJob({
        kind: "PRECHECK",
        printer: { ...baseJob().printer, openCashDrawer: true },
      }),
    );

    const pulse = Buffer.from([0x1b, 0x70, 0, 25, 250]);
    expect(withoutDrawer.includes(pulse)).toBe(false);
    expect(withDrawer.includes(pulse)).toBe(true);
    // Pre-check should never pop cash drawer
    expect(precheck.includes(pulse)).toBe(false);
  });

  it("ajusta el ancho a 32 columnas en 58mm vs 48 columnas en 80mm", () => {
    const preview58 = renderEscPosPreview(
      baseJob({ printer: { ...baseJob().printer, widthMm: 58 } }),
    );
    const preview80 = renderEscPosPreview(
      baseJob({ printer: { ...baseJob().printer, widthMm: 80 } }),
    );

    expect(preview58).toContain("-".repeat(32));
    expect(preview58).not.toContain("-".repeat(48));
    expect(preview80).toContain("-".repeat(48));
  });

  it("renderiza STATION_TICKET, PRECHECK y Z_REPORT correctamente en texto legible", () => {
    const stationText = renderEscPosPreview(
      baseJob({
        kind: "STATION_TICKET",
        payload: {
          stationName: "Cocina",
          orderNumber: 12,
          tableName: "Mesa 4",
          waiterName: "Mateo",
          roundNumber: 2,
          items: [{ name: "Picada Pequeña", quantity: 1, notes: "Sin cebolla" }],
          timestamp: "2026-12-03T15:00:00.000Z",
        },
      }),
    );
    expect(stationText).toContain("COMANDA COCINA");
    expect(stationText).toContain("1x Picada Pequeña");
    expect(stationText).toContain("Sin cebolla");

    const precheckText = renderEscPosPreview(
      baseJob({
        kind: "PRECHECK",
        payload: {
          tenantName: "La Rockola",
          branchName: "Sede Poblado",
          orderNumber: 12,
          tableName: "Mesa 4",
          waiterName: "Mateo",
          subtotalCop: 32000,
          discountCop: 0,
          tipCop: 0,
          suggestedTipCop: 3200,
          totalCop: 32000,
          paidCop: 0,
          items: [{ name: "Picada Pequeña", quantity: 1, totalPriceCop: 32000 }],
          payments: [],
        },
      }),
    );
    expect(precheckText).toContain("PRE-CUENTA #12");
    expect(precheckText).toContain("$ 32.000");

    const zText = renderEscPosPreview(
      baseJob({
        kind: "Z_REPORT",
        payload: {
          tenantName: "La Rockola",
          branchName: "Sede Poblado",
          registerName: "Caja Principal",
          openedBy: "Carlos",
          closedBy: "Admin",
          baseCashCop: 200000,
          grossPaymentsCop: 500000,
          tipsCop: 30000,
          expectedCashCop: 450000,
          countedCashCop: 450000,
          discrepancyCashCop: 0,
          expectedNequiCop: 150000,
          countedNequiCop: 150000,
          discrepancyNequiCop: 0,
          expectedCardCop: 100000,
          countedCardCop: 100000,
          discrepancyCardCop: 0,
        },
      }),
    );
    expect(zText).toContain("CIERRE DE TURNO (REPORTE Z)");
    expect(zText).toContain("$ 500.000");
  });
});
