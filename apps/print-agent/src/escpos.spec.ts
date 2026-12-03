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

  it("emite comandos ESC/POS GS ( k para QR nativo y encabezado fiscal DIAN cuando hay CUDE", () => {
    const fiscalJob = baseJob({
      kind: "RECEIPT",
      payload: {
        tenantName: "La Rockola",
        branchName: "Sede Poblado",
        orderNumber: 25,
        tableName: "Mesa 2",
        waiterName: "Sofía",
        subtotalCop: 50000,
        discountCop: 0,
        tipCop: 5000,
        totalCop: 55000,
        paidCop: 55000,
        dianStatus: "ISSUED",
        dianNumber: "POS-1045",
        dianCude: "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d",
        dianQrCode: "https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=9a8b7c",
        dianLegalName: "LA ROCKOLA BAR S.A.S.",
        dianNit: "901234567-1",
        dianResolution: "18764000001234",
        dianRangeFrom: 1,
        dianRangeTo: 5000,
        dianTaxType: "ICO",
        dianTaxRate: 8,
        customerName: "Juan Pérez",
        customerDocType: "CC",
        customerDocNumber: "1020304050",
        items: [{ name: "Club Colombia", quantity: 5, totalPriceCop: 50000 }],
        payments: [{ method: "NEQUI", amountCop: 55000 }],
      },
    });

    const preview = renderEscPosPreview(fiscalJob);
    expect(preview).toContain("LA ROCKOLA BAR S.A.S.");
    expect(preview).toContain("NIT: 901234567-1");
    expect(preview).toContain("DOCUMENTO EQUIVALENTE ELECTRÓNICO POS");
    expect(preview).toContain("No. POS-1045");
    expect(preview).toContain("ICO (8%)");
    expect(preview).toContain("CUDE:");
    expect(preview).toContain("9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d");

    const buf = buildEscPosBuffer(fiscalJob);
    // GS ( k Model 2 select: 1D 28 6B 04 00 31 41 32 00
    expect(buf.includes(Buffer.from([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]))).toBe(true);
    // GS ( k Print symbol: 1D 28 6B 03 00 31 51 30
    expect(buf.includes(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]))).toBe(true);
    expect(buf.toString("utf8")).toContain("searchqr?documentkey=9a8b7c");
  });

  it("genera COVER_TICKET con valor gigante, código corto y QR nativo GS ( k", () => {
    const coverJob = baseJob({
      kind: "COVER_TICKET",
      payload: {
        tenantName: "La Rockola Club",
        branchName: "Sede Poblado",
        code: "C-9428",
        faceValueCop: 50000,
        promoterName: "Carlos RRPP",
        timestamp: "2026-12-06T23:00:00.000Z",
      },
    });

    const preview = renderEscPosPreview(coverJob);
    expect(preview).toContain("COVER CONSUMIBLE");
    expect(preview).toContain("$ 50.000 COP");
    expect(preview).toContain("CODIGO: C-9428");
    expect(preview).toContain("RRPP: Carlos RRPP");
    expect(preview).toContain("No reembolsable");

    const buf = buildEscPosBuffer(coverJob);
    expect(buf.includes(Buffer.from([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]))).toBe(true);
    expect(buf.toString("utf8")).toContain("C-9428");
  });
});
