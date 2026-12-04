import { describe, expect, it } from "vitest";
import { encodeCp858, renderEscPosPreview, wrapText } from "./escpos";

describe("escpos formatting & encoding", () => {
  it("wraps 96-character unspaced DIAN CUDE across lines without truncation", () => {
    const cude = "a1b2c3d4e5".repeat(9) + "f67890"; // 96 chars
    expect(cude).toHaveLength(96);

    const wrapped = wrapText(`CUDE: ${cude}`, 48);
    expect(wrapped.length).toBeGreaterThanOrEqual(3);
    expect(wrapped.join("")).toBe(`CUDE:${cude}`);

    const preview = renderEscPosPreview({
      jobId: "job-1",
      kind: "RECEIPT",
      printer: {
        id: "pr-1",
        name: "Caja",
        type: "NETWORK",
        host: "192.168.1.50",
        port: 9100,
        widthMm: 80,
        openCashDrawer: false,
      },
      payload: {
        tenantName: "Bar Prueba",
        branchName: "Sede Centro",
        orderNumber: 12,
        tableName: "Mesa 4",
        items: [{ name: "Club Colombia", quantity: 2, unitPriceCop: 10000, totalPriceCop: 20000 }],
        subtotalCop: 20000,
        totalCop: 20000,
        paidCop: 20000,
        dianStatus: "ISSUED",
        dianNumber: "EPOS-12",
        dianCude: cude,
      },
    });
    const normalized = preview.replace(/\n/g, "");
    expect(normalized).toContain(cude);
  });

  it("normalizes NFD accents and maps Spanish CP858 glyphs accurately", () => {
    const nfd = "Cafe\u0301 Pin\u0303a € ¡Hola!".normalize("NFD");
    const buf = encodeCp858(nfd);
    // Does not replace accented characters with '?' (0x3f)
    expect(buf.includes(0x3f)).toBe(false);
    expect(buf.includes(0x82)).toBe(true); // é
    expect(buf.includes(0xa4)).toBe(true); // ñ
    expect(buf.includes(0xd5)).toBe(true); // €
  });
});
