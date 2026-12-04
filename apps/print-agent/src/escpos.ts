export type PrintJobKind =
  | "STATION_TICKET"
  | "PRECHECK"
  | "RECEIPT"
  | "Z_REPORT"
  | "TEST"
  | "COVER_TICKET";

export interface PrintJobPrinter {
  id: string;
  name: string;
  type: string;
  host: string | null;
  port: number;
  widthMm: number;
  openCashDrawer: boolean;
}

export interface PrintJobDispatch {
  jobId: string;
  kind: PrintJobKind;
  printer: PrintJobPrinter;
  payload: Record<string, unknown>;
}

const ESC = 0x1b;
const GS = 0x1d;

const CP858_MAP: Record<string, number> = {
  á: 0xa0,
  é: 0x82,
  í: 0xa1,
  ó: 0xa2,
  ú: 0xa3,
  ñ: 0xa4,
  Ñ: 0xa5,
  Á: 0xb5,
  É: 0x90,
  Í: 0xd6,
  Ó: 0xe0,
  Ú: 0xe9,
  ü: 0x81,
  Ü: 0x9a,
  "¡": 0xad,
  "¿": 0xa8,
  "°": 0xf8,
  "€": 0xd5,
};

const METHOD_LABELS: Record<string, string> = {
  CASH: "Efectivo",
  NEQUI: "Nequi",
  CARD: "Datáfono",
  OTHER: "Otro",
};

export function encodeCp858(text: string): Buffer {
  const normalized = text.normalize("NFC");
  const bytes: number[] = [];
  for (const ch of normalized) {
    const mapped = CP858_MAP[ch];
    if (mapped !== undefined) {
      bytes.push(mapped);
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (ch === "\n" || ch === "\r") {
      bytes.push(code);
    } else {
      bytes.push(0x3f); // '?'
    }
  }
  return Buffer.from(bytes);
}

function asStr(val: unknown, fallback = ""): string {
  return typeof val === "string" ? val : typeof val === "number" ? String(val) : fallback;
}

function asNum(val: unknown, fallback = 0): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function formatCop(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const abs = Math.round(Math.abs(amount));
  const formatted = String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}$ ${formatted}`;
}

function formatBogotaDate(iso: string): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function wrapText(text: string, width: number): string[] {
  const clean = text.trim();
  if (!clean || width <= 0) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (word.length > width) {
      if (current) {
        lines.push(current);
        current = "";
      }
      for (let offset = 0; offset < word.length; offset += width) {
        const chunk = word.slice(offset, offset + width);
        if (offset + width < word.length) {
          lines.push(chunk);
        } else {
          current = chunk;
        }
      }
      continue;
    }

    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function twoCol(left: string, right: string, width: number): string {
  const cleanLeft = left.trim();
  const cleanRight = right.trim();
  const space = Math.max(1, width - cleanLeft.length - cleanRight.length);
  if (cleanLeft.length + 1 + cleanRight.length > width) {
    const truncatedLeft = cleanLeft.slice(0, Math.max(1, width - cleanRight.length - 1));
    return `${truncatedLeft} ${cleanRight}`;
  }
  return `${cleanLeft}${" ".repeat(space)}${cleanRight}`;
}

interface TextSegment {
  text: string;
  align?: "left" | "center" | "right";
  bold?: boolean;
  doubleHeight?: boolean;
  qrData?: string;
}

/**
 * Generates native ESC/POS 2D QR Code commands (GS ( k, Model 2) centered on paper.
 */
export function buildQrCodeBytes(data: string, moduleSize = 5): Buffer {
  const clean = data.trim();
  if (!clean) return Buffer.alloc(0);
  const dataBuf = Buffer.from(clean, "utf8");
  const storeLen = dataBuf.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;
  const safeSize = Math.min(Math.max(Math.trunc(moduleSize), 3), 8);

  return Buffer.concat([
    // Center align
    Buffer.from([ESC, 0x61, 1]),
    // Select QR Model 2: GS ( k 4 0 49 65 50 0
    Buffer.from([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]),
    // Set module size: GS ( k 3 0 49 67 n
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, safeSize]),
    // Set error correction M (49): GS ( k 3 0 49 69 49
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]),
    // Store QR symbol data: GS ( k pL pH 49 80 48 data
    Buffer.from([GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]),
    dataBuf,
    // Print stored QR symbol: GS ( k 3 0 49 81 48
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]),
    Buffer.from([0x0a, ESC, 0x61, 0]),
  ]);
}

function buildTicketSegments(
  kind: PrintJobKind,
  payload: Record<string, unknown>,
  width: number,
): TextSegment[] {
  const line = "-".repeat(width);
  const heavy = "=".repeat(width);
  const segs: TextSegment[] = [];

  if (kind === "TEST") {
    segs.push(
      { text: asStr(payload.tenantName, "Bar / Tomadero"), align: "center", bold: true, doubleHeight: true },
      { text: asStr(payload.branchName, "Sede Principal"), align: "center", bold: true },
      { text: line },
      { text: "PRUEBA DE IMPRESIÓN ESC/POS", align: "center", bold: true },
      { text: `Impresora: ${asStr(payload.printerName, "Térmica")}` },
      { text: `Ancho papel: ${width === 32 ? "58mm (32 col)" : "80mm (48 col)"}` },
      { text: `Fecha: ${formatBogotaDate(asStr(payload.timestamp))}` },
      { text: "Tildes OK: á é í ó ú ñ Ñ ¡ ¿" },
      { text: heavy },
    );
    return segs;
  }

  if (kind === "STATION_TICKET") {
    const stationName = asStr(payload.stationName, "Barra Principal").toUpperCase();
    const orderNum = asNum(payload.orderNumber, 0);
    const roundNum = asNum(payload.roundNumber, 1);
    const tableName = asStr(payload.tableName, "Barra Rápida");
    const waiterName = asStr(payload.waiterName, "");
    const rawItems = Array.isArray(payload.items) ? payload.items : [];

    segs.push(
      { text: `COMANDA ${stationName}`, align: "center", bold: true, doubleHeight: true },
      { text: `${tableName}  |  #${orderNum}  |  Ronda ${roundNum}`, align: "center", bold: true },
      { text: `Mesero: ${waiterName}  -  ${formatBogotaDate(asStr(payload.timestamp))}` },
      { text: heavy },
    );

    for (const raw of rawItems) {
      if (typeof raw !== "object" || raw === null) continue;
      const item = raw as Record<string, unknown>;
      const qty = asNum(item.quantity, 1);
      const name = asStr(item.name, "Producto");
      segs.push({ text: `${qty}x ${name}`, bold: true, doubleHeight: true });
      const notes = asStr(item.notes, "").trim();
      if (notes) {
        for (const wrapped of wrapText(`  Nota: ${notes}`, width)) {
          segs.push({ text: wrapped });
        }
      }
    }

    segs.push({ text: heavy });
    return segs;
  }

  if (kind === "PRECHECK" || kind === "RECEIPT") {
    const isReceipt = kind === "RECEIPT";
    const tenantName = asStr(payload.tenantName, "Bar / Tomadero");
    const branchName = asStr(payload.branchName, "Sede Principal");
    const address = asStr(payload.branchAddress, "");
    const phone = asStr(payload.branchPhone, "");
    const tableName = asStr(payload.tableName, "Barra Rápida");
    const waiterName = asStr(payload.waiterName, "");
    const orderNum = asNum(payload.orderNumber, 0);
    const subtotal = asNum(payload.subtotalCop, 0);
    const discount = asNum(payload.discountCop, 0);
    const discountReason = asStr(payload.discountReason, "");
    const tip = asNum(payload.tipCop, 0);
    const suggestedTip = asNum(payload.suggestedTipCop, 0);
    const total = asNum(payload.totalCop, 0);
    const paid = asNum(payload.paidCop, 0);
    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    const rawPayments = Array.isArray(payload.payments) ? payload.payments : [];

    const dianStatus = asStr(payload.dianStatus, "NOT_APPLICABLE");
    const dianNumber = asStr(payload.dianNumber, "");
    const dianCude = asStr(payload.dianCude, "");
    const dianQrCode = asStr(payload.dianQrCode, "");
    const isFiscalPos = isReceipt && dianStatus === "ISSUED" && Boolean(dianNumber || dianCude);
    const dianLegalName = asStr(payload.dianLegalName, tenantName);
    const dianNit = asStr(payload.dianNit, "");
    const dianResolution = asStr(payload.dianResolution, "");
    const dianRangeFrom = asNum(payload.dianRangeFrom, 0);
    const dianRangeTo = asNum(payload.dianRangeTo, 0);
    const dianTaxType = asStr(payload.dianTaxType, "ICO");
    const dianTaxRate = asNum(payload.dianTaxRate, 0);
    const customerName = asStr(payload.customerName, "Consumidor Final");
    const customerDocType = asStr(payload.customerDocType, "CC");
    const customerDocNumber = asStr(payload.customerDocNumber, "222222222222");

    segs.push(
      {
        text: isFiscalPos ? dianLegalName : tenantName,
        align: "center",
        bold: true,
        doubleHeight: true,
      },
      { text: branchName, align: "center", bold: true },
    );
    if (isFiscalPos && dianNit) {
      segs.push({ text: `NIT: ${dianNit}`, align: "center" });
    }
    if (address) segs.push({ text: address, align: "center" });
    if (phone) segs.push({ text: `Tel: ${phone}`, align: "center" });

    if (isFiscalPos) {
      segs.push(
        { text: line },
        { text: "DOCUMENTO EQUIVALENTE ELECTRÓNICO POS", align: "center", bold: true },
        { text: `No. ${dianNumber}`, align: "center", bold: true },
      );
      if (dianResolution) {
        const rangeText =
          dianRangeFrom > 0 && dianRangeTo > 0
            ? ` (Rango ${dianRangeFrom}-${dianRangeTo})`
            : "";
        for (const rLine of wrapText(`Res. DIAN ${dianResolution}${rangeText}`, width)) {
          segs.push({ text: rLine, align: "center" });
        }
      }
      segs.push(
        { text: `Cliente: ${customerName}` },
        { text: `${customerDocType}: ${customerDocNumber}` },
        { text: `${tableName}  |  Atiende: ${waiterName}` },
        { text: `Fecha: ${formatBogotaDate(asStr(payload.dianIssuedAt) || asStr(payload.timestamp))}` },
      );
    } else {
      segs.push(
        { text: line },
        {
          text: isReceipt ? `RECIBO DE PAGO #${orderNum}` : `PRE-CUENTA #${orderNum}`,
          align: "center",
          bold: true,
        },
        { text: `${tableName}  |  Atiende: ${waiterName}` },
        { text: `Fecha: ${formatBogotaDate(asStr(payload.timestamp))}` },
      );
    }

    segs.push(
      { text: line },
      { text: twoCol("Cant Producto", "Total", width), bold: true },
      { text: line },
    );

    for (const raw of rawItems) {
      if (typeof raw !== "object" || raw === null) continue;
      const item = raw as Record<string, unknown>;
      const qty = asNum(item.quantity, 1);
      const name = asStr(item.name, "Producto");
      const totalPrice = asNum(item.totalPriceCop, 0);
      segs.push({ text: twoCol(`${qty}x ${name}`, formatCop(totalPrice), width) });
    }

    segs.push({ text: line });
    segs.push({ text: twoCol("Subtotal", formatCop(subtotal), width) });
    if (discount > 0) {
      const label = discountReason ? `Descuento (${discountReason})` : "Descuento";
      segs.push({ text: twoCol(label, `-${formatCop(discount)}`, width) });
    }
    if (isFiscalPos && dianTaxType !== "EXEMPT" && dianTaxRate > 0) {
      const taxableNet = Math.max(0, subtotal - discount);
      const base = Math.round(taxableNet / (1 + dianTaxRate / 100));
      const taxVal = taxableNet - base;
      segs.push(
        { text: twoCol("Base Gravable", formatCop(base), width) },
        { text: twoCol(`${dianTaxType} (${dianTaxRate}%)`, formatCop(taxVal), width) },
      );
    }
    if (tip > 0) {
      segs.push({ text: twoCol("Propina", formatCop(tip), width) });
    } else if (!isReceipt && suggestedTip > 0) {
      segs.push({ text: twoCol("Propina sugerida (10%)", formatCop(suggestedTip), width) });
    }
    segs.push({ text: heavy });
    segs.push({
      text: twoCol("TOTAL", formatCop(total), width),
      bold: true,
      doubleHeight: true,
    });

    if (paid > 0 || rawPayments.length > 0) {
      segs.push({ text: line });
      for (const rawPay of rawPayments) {
        if (typeof rawPay !== "object" || rawPay === null) continue;
        const p = rawPay as Record<string, unknown>;
        const methodLabel = METHOD_LABELS[asStr(p.method, "OTHER")] ?? asStr(p.method);
        segs.push({
          text: twoCol(`Pago ${methodLabel}`, formatCop(asNum(p.amountCop, 0)), width),
        });
      }
      const remaining = Math.max(0, total - paid);
      if (remaining > 0) {
        segs.push({ text: twoCol("Saldo pendiente", formatCop(remaining), width), bold: true });
      }
    }

    if (isFiscalPos) {
      segs.push({ text: line });
      if (dianQrCode) {
        segs.push({ text: "[QR DIAN]", align: "center", qrData: dianQrCode });
      }
      if (dianCude) {
        segs.push({ text: "CUDE:", align: "center", bold: true });
        for (const cudeLine of wrapText(dianCude, width)) {
          segs.push({ text: cudeLine, align: "center" });
        }
      }
      segs.push(
        { text: "Representación gráfica POS Electrónico", align: "center" },
        { text: "Gracias por su visita", align: "center" },
      );
    } else {
      segs.push(
        { text: line },
        {
          text: isReceipt ? "Gracias por su visita" : "Documento informativo no válido como factura",
          align: "center",
        },
      );
    }
    return segs;
  }

  if (kind === "COVER_TICKET") {
    const tenantName = asStr(payload.tenantName, "Bar / Discoteca");
    const branchName = asStr(payload.branchName, "Sede Principal");
    const code = asStr(payload.code, "C-0000");
    const faceValue = asNum(payload.faceValueCop, 0);
    const promoterName = asStr(payload.promoterName, "");

    segs.push(
      { text: tenantName, align: "center", bold: true, doubleHeight: true },
      { text: branchName, align: "center", bold: true },
      { text: `Fecha: ${formatBogotaDate(asStr(payload.timestamp))}`, align: "center" },
      { text: heavy },
      { text: "COVER CONSUMIBLE", align: "center", bold: true, doubleHeight: true },
      { text: `${formatCop(faceValue)} COP`, align: "center", bold: true, doubleHeight: true },
      { text: heavy },
      { text: `[QR ${code}]`, align: "center", qrData: code },
      { text: `CODIGO: ${code}`, align: "center", bold: true, doubleHeight: true },
    );
    if (promoterName) {
      segs.push({ text: `RRPP: ${promoterName}`, align: "center" });
    }
    segs.push({ text: line });
    for (const wrapped of wrapText(
      "Presenta este codigo en barra o mesa para redimir en tu consumo. No reembolsable.",
      width,
    )) {
      segs.push({ text: wrapped, align: "center" });
    }
    return segs;
  }

  // Z_REPORT
  const expectedCash = asNum(payload.expectedCashCop, 0);
  const expectedNequi = asNum(payload.expectedNequiCop, 0);
  const expectedCard = asNum(payload.expectedCardCop, 0);
  const countedCash = asNum(payload.countedCashCop, 0);
  const countedNequi = asNum(payload.countedNequiCop, 0);
  const countedCard = asNum(payload.countedCardCop, 0);
  const discCash = asNum(payload.discrepancyCashCop, 0);
  const discNequi = asNum(payload.discrepancyNequiCop, 0);
  const discCard = asNum(payload.discrepancyCardCop, 0);

  segs.push(
    { text: asStr(payload.tenantName, "Bar / Tomadero"), align: "center", bold: true, doubleHeight: true },
    { text: `${asStr(payload.branchName, "Sede")} - ${asStr(payload.registerName, "Caja")}`, align: "center", bold: true },
    { text: "CIERRE DE TURNO (REPORTE Z)", align: "center", bold: true },
    { text: line },
    { text: `Abrió: ${asStr(payload.openedBy)}` },
    { text: `Cerró: ${asStr(payload.closedBy)}` },
    { text: `Inicio: ${formatBogotaDate(asStr(payload.openedAt))}` },
    { text: `Cierre: ${formatBogotaDate(asStr(payload.closedAt))}` },
    { text: heavy },
    { text: twoCol("Base inicial", formatCop(asNum(payload.baseCashCop)), width) },
    { text: twoCol("Recaudo bruto", formatCop(asNum(payload.grossPaymentsCop)), width), bold: true },
    { text: twoCol("Propinas", formatCop(asNum(payload.tipsCop)), width) },
    { text: line },
    { text: twoCol("Efectivo esperado", formatCop(expectedCash), width) },
    { text: twoCol("Efectivo contado", formatCop(countedCash), width) },
    { text: twoCol("Dif. Efectivo", formatCop(discCash), width), bold: true },
    { text: line },
    { text: twoCol("Nequi esperado / cont.", `${formatCop(expectedNequi)} / ${formatCop(countedNequi)}`, width) },
    { text: twoCol("Dif. Nequi", formatCop(discNequi), width) },
    { text: twoCol("Datáfono esp. / cont.", `${formatCop(expectedCard)} / ${formatCop(countedCard)}`, width) },
    { text: twoCol("Dif. Datáfono", formatCop(discCard), width) },
    { text: heavy },
  );

  const notes = asStr(payload.notes, "").trim();
  if (notes) {
    for (const wrapped of wrapText(`Notas: ${notes}`, width)) {
      segs.push({ text: wrapped });
    }
    segs.push({ text: line });
  }
  return segs;
}

export function renderEscPosPreview(job: PrintJobDispatch): string {
  const width = job.printer.widthMm === 58 ? 32 : 48;
  const segments = buildTicketSegments(job.kind, job.payload, width);
  return segments.map((s) => s.text).join("\n");
}

export function buildEscPosBuffer(job: PrintJobDispatch): Buffer {
  const width = job.printer.widthMm === 58 ? 32 : 48;
  const segments = buildTicketSegments(job.kind, job.payload, width);

  const chunks: Buffer[] = [
    // ESC @ (init printer)
    Buffer.from([ESC, 0x40]),
    // ESC t 19 -> select PC858 multilingual codepage
    Buffer.from([ESC, 0x74, 19]),
  ];

  for (const seg of segments) {
    if (seg.qrData) {
      chunks.push(buildQrCodeBytes(seg.qrData, width === 32 ? 4 : 5));
      continue;
    }
    const alignByte = seg.align === "center" ? 1 : seg.align === "right" ? 2 : 0;
    chunks.push(Buffer.from([ESC, 0x61, alignByte]));
    chunks.push(Buffer.from([ESC, 0x45, seg.bold ? 1 : 0]));
    chunks.push(Buffer.from([GS, 0x21, seg.doubleHeight ? 0x01 : 0x00]));
    chunks.push(encodeCp858(seg.text));
    chunks.push(Buffer.from([0x0a]));
  }

  // Reset style & align, feed 4 lines, partial cut
  chunks.push(
    Buffer.from([ESC, 0x45, 0, GS, 0x21, 0, ESC, 0x61, 0]),
    Buffer.from([0x0a, 0x0a, 0x0a, 0x0a]),
    Buffer.from([GS, 0x56, 66, 0]),
  );

  if (job.printer.openCashDrawer && (job.kind === "RECEIPT" || job.kind === "Z_REPORT" || job.kind === "TEST")) {
    // ESC p 0 25 250 -> open RJ11 cash drawer connected to thermal printer
    chunks.push(Buffer.from([ESC, 0x70, 0, 25, 250]));
  }

  return Buffer.concat(chunks);
}
