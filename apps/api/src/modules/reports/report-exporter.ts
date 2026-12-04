import ExcelJS from "exceljs";

export type ExportDataset = "sales" | "shifts" | "staff" | "voids" | "promoters";

export interface ExportSalesBreakdown {
  kpis: {
    netSalesCop: number;
    cogsCop: number;
    grossProfitCop: number;
    grossMarginPct: number;
    tipsCop: number;
    expensesCop: number;
  };
  byMethod: Record<string, number>;
  byCategory: { categoryName: string; quantity: number; totalCop: number }[];
  topProducts: {
    productName: string;
    categoryName: string;
    quantity: number;
    totalCop: number;
    costCop: number;
    marginPct: number;
  }[];
}

export interface ExportSheetInput {
  sheetName: string;
  title: string;
  headers: string[];
  rows: (string | number)[][];
  summableColIndices: number[];
}

const METHOD_LABELS_ES: Record<string, string> = {
  CASH: "Efectivo",
  NEQUI: "Nequi",
  CARD: "Datáfono",
  OTHER: "Otro",
};

/**
 * EN: Neutralizes CSV/Excel formula injection (=, +, -, @, tab, CR) by prefixing an apostrophe on
 *     user-controlled strings so product/customer/table names cannot execute macros when opened.
 * ES: Neutraliza la inyección de fórmulas en CSV/Excel anteponiendo un apóstrofo a cadenas que inicien
 *     con =, +, -, @, tab o CR, evitando ejecución involuntaria al abrir reportes con nombres libres.
 */
export function sanitizeSpreadsheetCell(value: string | number): string | number {
  if (typeof value !== "string") return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvCell(value: string | number): string {
  const safe = sanitizeSpreadsheetCell(value);
  const str = String(safe);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function addStyledSheet(
  workbook: ExcelJS.Workbook,
  periodLabel: string,
  input: ExportSheetInput,
): void {
  const { sheetName, title, headers, rows, summableColIndices } = input;
  const sheet = workbook.addWorksheet(sheetName);
  const colCount = Math.max(headers.length, 1);

  const titleRow = sheet.addRow([title]);
  if (colCount > 1) {
    sheet.mergeCells(1, 1, 1, colCount);
  }
  titleRow.height = 26;
  const titleCell = titleRow.getCell(1);
  titleCell.font = { bold: true, size: 13, color: { argb: "FFF59E0B" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "left" };

  const metaRow = sheet.addRow([periodLabel]);
  if (colCount > 1) {
    sheet.mergeCells(2, 1, 2, colCount);
  }
  metaRow.getCell(1).font = { italic: true, size: 10, color: { argb: "FF475569" } };

  sheet.addRow([]);

  const headerRow = sheet.addRow(headers);
  headerRow.height = 22;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF59E0B" },
    };
    cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    cell.alignment = { vertical: "middle" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFD97706" } },
      bottom: { style: "thin", color: { argb: "FFD97706" } },
    };
  });

  sheet.views = [{ state: "frozen", ySplit: 4 }];
  sheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4, column: colCount },
  };

  rows.forEach((rowVals, idx) => {
    const safeVals = rowVals.map((val) => sanitizeSpreadsheetCell(val));
    const row = sheet.addRow(safeVals);
    const isAlt = idx % 2 === 1;
    row.eachCell((cell, colNumber) => {
      if (isAlt) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }
      if (typeof cell.value === "number") {
        cell.alignment = { horizontal: "right" };
      }
      if (headers[colNumber - 1]?.toLowerCase() === "descuadre (cop)") {
        const val = typeof cell.value === "number" ? cell.value : 0;
        if (val < 0) {
          cell.font = { bold: true, color: { argb: "FFDC2626" } };
        }
      }
    });
  });

  if (rows.length > 0 && summableColIndices.length > 0) {
    const summableSet = new Set(summableColIndices);
    const totalsRowValues: (string | number)[] = headers.map((_, colIdx) => {
      if (colIdx === 0) return "TOTAL";
      if (!summableSet.has(colIdx)) return "";
      return rows.reduce((sum, r) => {
        const v = r[colIdx];
        return sum + (typeof v === "number" ? v : 0);
      }, 0);
    });
    const totalRow = sheet.addRow(totalsRowValues);
    totalRow.height = 22;
    totalRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FF0F172A" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFFEF3C7" },
      };
      cell.border = {
        top: { style: "medium", color: { argb: "FFF59E0B" } },
        bottom: { style: "double", color: { argb: "FFF59E0B" } },
      };
    });
  }

  headers.forEach((header, idx) => {
    const col = sheet.getColumn(idx + 1);
    if (header.includes("(COP)")) {
      col.numFmt = '"$ "#,##0';
    } else if (
      ["comandas", "unidades", "cantidad", "anulaciones", "covers vendidos", "mesas / palcos"].includes(
        header.toLowerCase(),
      )
    ) {
      col.numFmt = "#,##0";
    } else if (header.includes("%")) {
      col.numFmt = '0.0"%"';
    }
    const maxLen = Math.max(header.length, ...rows.map((r) => String(r[idx] ?? "").length));
    col.width = Math.min(Math.max(maxLen + 5, 13), 42);
  });
}

export async function renderReportFile(params: {
  format: "xlsx" | "csv";
  dataset: ExportDataset;
  fromStr: string;
  toStr: string;
  primarySheet: ExportSheetInput;
  salesOverview?: ExportSalesBreakdown | null;
}): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
  const { format, dataset, fromStr, toStr, primarySheet, salesOverview } = params;
  const filename = `reporte-${dataset}-${fromStr}-${toStr}.${format}`;

  if (format === "csv") {
    const lines = [primarySheet.headers, ...primarySheet.rows].map((row) =>
      row.map((cell) => csvCell(cell)).join(","),
    );
    // EN/ES: UTF-8 BOM (\uFEFF) ensures desktop Excel renders Spanish accents and ñ without mojibake.
    const csvContent = `\uFEFF${lines.join("\r\n")}`;
    return {
      buffer: Buffer.from(csvContent, "utf8"),
      filename,
      contentType: "text/csv; charset=utf-8",
    };
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "NightFlow POS";
  workbook.created = new Date();
  const generatedAt = new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date());
  const periodLabel = `Periodo: ${fromStr} al ${toStr} · Generado: ${generatedAt}`;

  addStyledSheet(workbook, periodLabel, primarySheet);

  if (salesOverview) {
    addStyledSheet(workbook, periodLabel, {
      sheetName: "Top Productos",
      title: "NightFlow POS · Productos Más Vendidos",
      headers: ["Producto", "Categoría", "Unidades", "Total (COP)", "Costo (COP)", "% Margen"],
      rows: salesOverview.topProducts.map((p) => [
        p.productName,
        p.categoryName,
        p.quantity,
        p.totalCop,
        p.costCop,
        p.marginPct,
      ]),
      summableColIndices: [2, 3, 4],
    });

    addStyledSheet(workbook, periodLabel, {
      sheetName: "Rentabilidad",
      title: "NightFlow POS · Rentabilidad Real",
      headers: ["Indicador", "Valor (COP) / %"],
      rows: [
        ["Ventas Netas", salesOverview.kpis.netSalesCop],
        ["Costo de Ventas (COGS)", salesOverview.kpis.cogsCop],
        ["Utilidad Bruta", salesOverview.kpis.grossProfitCop],
        ["Margen Bruto %", `${salesOverview.kpis.grossMarginPct}%`],
        ["Propinas Recaudadas", salesOverview.kpis.tipsCop],
        ["Gastos Caja Menor", salesOverview.kpis.expensesCop],
      ],
      summableColIndices: [],
    });

    const breakdownRows: (string | number)[][] = [
      ...Object.entries(salesOverview.byMethod).map(([m, val]) => [
        "Método de pago",
        METHOD_LABELS_ES[m] ?? m,
        0,
        val,
      ]),
      ...salesOverview.byCategory.map((c) => [
        "Categoría",
        c.categoryName,
        c.quantity,
        c.totalCop,
      ]),
    ];
    addStyledSheet(workbook, periodLabel, {
      sheetName: "Métodos y Categorías",
      title: "NightFlow POS · Desglose de Ventas",
      headers: ["Tipo", "Concepto", "Unidades", "Total (COP)"],
      rows: breakdownRows,
      // Both methods and categories are listed in this table, so summing column 3 would double-count sales.
      summableColIndices: [],
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    filename,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
}
