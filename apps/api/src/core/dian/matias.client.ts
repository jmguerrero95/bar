import { Injectable } from "@nestjs/common";
import { computeNitDv, normalizeNit } from "./crypto.util";

export interface MatiasRuntimeConfig {
  environment: "SANDBOX" | "PRODUCTION";
  apiKey: string;
  companyId: string | null;
  legalName: string;
  nit: string;
  taxType: "ICO" | "IVA" | "EXEMPT";
  taxRate: number;
  prefix: string;
  resolution: string;
  resolutionDate?: string | null;
  rangeFrom?: number | null;
  rangeTo?: number | null;
  technicalKey?: string | null;
}

export interface MatiasLineInput {
  code: string;
  description: string;
  quantity: number;
  grossTotalCop: number;
}

export interface MatiasCustomerInput {
  docType: "CC" | "NIT" | "CE" | "PASAPORTE";
  docNumber: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
}

export interface MatiasPaymentInput {
  method: "CASH" | "NEQUI" | "CARD" | "OTHER";
  amountCop: number;
}

export interface MatiasPosIssueInput {
  documentNumber: number;
  issuedAt: Date;
  lines: MatiasLineInput[];
  payments: MatiasPaymentInput[];
  tipCop: number;
  discountCop: number;
  customer?: MatiasCustomerInput | null;
  orderNumber: number;
}

export interface MatiasIssueResult {
  state: "ISSUED" | "PENDING_VALIDATION" | "RETRY" | "FAILED";
  cude: string | null;
  qrCode: string | null;
  message: string;
}

export interface MatiasCreditNoteInput {
  creditNoteNumber: number;
  originalNumber: string;
  originalCude: string;
  originalIssuedAt: Date;
  reason: string;
  lines: MatiasLineInput[];
  customer?: MatiasCustomerInput | null;
}

const DOC_TYPE_MAP: Record<string, string> = {
  CC: "13",
  NIT: "31",
  CE: "22",
  PASAPORTE: "41",
};

const PAYMENT_MEANS_MAP: Record<string, number> = {
  CASH: 10,
  CARD: 48,
  NEQUI: 49,
  OTHER: 1,
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatBogotaDateParts(date: Date): { dateStr: string; timeStr: string } {
  const isoParts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .format(date)
    .split(" ");
  return {
    dateStr: isoParts[0] ?? date.toISOString().slice(0, 10),
    timeStr: isoParts[1] ?? "12:00:00",
  };
}

@Injectable()
export class MatiasClient {
  private getBaseUrl(env: "SANDBOX" | "PRODUCTION"): string {
    if (env === "PRODUCTION") {
      return (process.env.MATIAS_PRODUCTION_URL || "https://api.matias-api.com").replace(/\/+$/, "");
    }
    return (process.env.MATIAS_SANDBOX_URL || "https://sandbox-api.matias-api.com").replace(/\/+$/, "");
  }

  private buildUrl(env: "SANDBOX" | "PRODUCTION", path: string, companyId?: string | null, query?: Record<string, string>): string {
    const url = new URL(`${this.getBaseUrl(env)}${path}`);
    if (companyId?.trim()) {
      url.searchParams.set("client_uuid", companyId.trim());
    }
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, v);
      }
    }
    return url.toString();
  }

  private mapCustomer(customer?: MatiasCustomerInput | null): Record<string, unknown> {
    if (!customer) {
      return {
        type_document_id: "13",
        identification_number: "222222222222",
        company_name: "Consumidor Final",
        email: "consumidorfinal@local.co",
        tax_level_code: "O-99",
      };
    }

    const typeDocId = DOC_TYPE_MAP[customer.docType] ?? "13";
    const base: Record<string, unknown> = {
      type_document_id: typeDocId,
      identification_number: customer.docNumber.trim(),
      company_name: customer.name.trim(),
      email: customer.email?.trim() || "cliente@sinregistro.co",
      tax_level_code: customer.docType === "NIT" ? "R-99-PN" : "O-99",
    };
    if (customer.docType === "NIT") {
      const parsed = normalizeNit(customer.docNumber);
      base.identification_number = parsed.identificationNumber;
      base.dv = parsed.dv || computeNitDv(parsed.identificationNumber);
    }
    if (customer.phone?.trim()) base.phone = customer.phone.trim();
    if (customer.address?.trim()) base.address = customer.address.trim();
    return base;
  }

  private buildTaxAndLines(
    lines: MatiasLineInput[],
    taxType: "ICO" | "IVA" | "EXEMPT",
    taxRate: number,
  ) {
    const taxId = taxType === "IVA" ? "1" : taxType === "ICO" ? "4" : null;
    const effectiveRate = taxType === "EXEMPT" ? 0 : taxRate;
    const mappedLines: Record<string, unknown>[] = [];
    let totalTaxable = 0;
    let totalTax = 0;

    for (const line of lines) {
      if (line.grossTotalCop <= 0 || line.quantity <= 0) continue;
      const taxableAmount =
        effectiveRate > 0 && taxId
          ? round2(line.grossTotalCop / (1 + effectiveRate / 100))
          : round2(line.grossTotalCop);
      const taxAmount = effectiveRate > 0 && taxId ? round2(line.grossTotalCop - taxableAmount) : 0;
      const unitBase = round2(taxableAmount / line.quantity);

      totalTaxable = round2(totalTaxable + taxableAmount);
      totalTax = round2(totalTax + taxAmount);

      const lineObj: Record<string, unknown> = {
        invoiced_quantity: String(line.quantity),
        quantity_units_id: "1093",
        line_extension_amount: taxableAmount.toFixed(2),
        free_of_charge_indicator: false,
        description: line.description,
        code: line.code,
        type_item_identifications_id: "4",
        price_amount: unitBase.toFixed(2),
        base_quantity: String(line.quantity),
      };

      if (taxId && effectiveRate > 0) {
        lineObj.tax_totals = [
          {
            tax_id: taxId,
            tax_amount: taxAmount.toFixed(2),
            taxable_amount: taxableAmount.toFixed(2),
            percent: effectiveRate,
          },
        ];
      }
      mappedLines.push(lineObj);
    }

    const totalTaxTotals =
      taxId && effectiveRate > 0 && totalTax > 0
        ? [
            {
              tax_id: taxId,
              tax_amount: totalTax.toFixed(2),
              taxable_amount: totalTaxable.toFixed(2),
              percent: effectiveRate,
            },
          ]
        : [];

    const payableTotal = round2(totalTaxable + totalTax);

    return {
      lines: mappedLines,
      tax_totals: totalTaxTotals,
      legal_monetary_totals: {
        line_extension_amount: totalTaxable.toFixed(2),
        tax_exclusive_amount: totalTaxable.toFixed(2),
        tax_inclusive_amount: payableTotal.toFixed(2),
        payable_amount: payableTotal.toFixed(2),
      },
    };
  }

  private parseMatiasResponse(statusCode: number, body: Record<string, unknown>): MatiasIssueResult {
    const dataObj =
      typeof body.data === "object" && body.data !== null
        ? (body.data as Record<string, unknown>)
        : {};

    const dianStatusCode = String(
      body.StatusCode ?? body.status_code ?? dataObj.StatusCode ?? "",
    );

    const cudeRaw =
      body.cude ??
      body.XmlDocumentKey ??
      body.document_key ??
      dataObj.cude ??
      dataObj.XmlDocumentKey ??
      dataObj.document_key;
    const qrRaw =
      body.qrCode ??
      body.QrCode ??
      body.qr ??
      dataObj.qrCode ??
      dataObj.QrCode ??
      dataObj.qr;
    const message = String(
      body.message ??
        body.StatusDescription ??
        dataObj.message ??
        (statusCode >= 200 && statusCode < 300 ? "Documento procesado" : `HTTP ${statusCode}`),
    );

    const isValid =
      body.IsValid === true ||
      body.IsValid === "true" ||
      body.success === true ||
      dataObj.IsValid === true ||
      dataObj.IsValid === "true";

    if (dianStatusCode === "98") {
      return {
        state: "PENDING_VALIDATION",
        cude: typeof cudeRaw === "string" ? cudeRaw : null,
        qrCode: typeof qrRaw === "string" ? qrRaw : null,
        message: message || "Documento en validación ante la DIAN (StatusCode 98)",
      };
    }

    if (statusCode >= 200 && statusCode < 300 && (isValid || typeof cudeRaw === "string")) {
      return {
        state: "ISSUED",
        cude: typeof cudeRaw === "string" ? cudeRaw : null,
        qrCode: typeof qrRaw === "string" ? qrRaw : null,
        message,
      };
    }

    if (statusCode === 409 || statusCode === 429 || statusCode >= 500) {
      return {
        state: "RETRY",
        cude: typeof cudeRaw === "string" ? cudeRaw : null,
        qrCode: typeof qrRaw === "string" ? qrRaw : null,
        message,
      };
    }

    return {
      state: "FAILED",
      cude: null,
      qrCode: null,
      message,
    };
  }

  private async requestJson(
    url: string,
    apiKey: string,
    method: "GET" | "POST",
    body?: Record<string, unknown>,
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });

    const text = await res.text();
    let json: Record<string, unknown> = {};
    if (text) {
      try {
        const parsed = JSON.parse(text) as unknown;
        if (typeof parsed === "object" && parsed !== null) {
          json = parsed as Record<string, unknown>;
        }
      } catch {
        json = { message: text.slice(0, 300) };
      }
    }
    return { status: res.status, json };
  }

  async testConnection(
    config: Pick<MatiasRuntimeConfig, "environment" | "apiKey" | "companyId" | "prefix">,
    sampleNumber = 1,
  ): Promise<{ ok: boolean; environment: string; message: string }> {
    const url = this.buildUrl(config.environment, "/status", config.companyId, {
      prefix: config.prefix || "POS",
      number: String(sampleNumber),
    });
    const { status, json } = await this.requestJson(url, config.apiKey, "GET");

    if (status === 401 || status === 403) {
      return {
        ok: false,
        environment: config.environment,
        message: "Token MATIAS API inválido o sin permisos (401/403)",
      };
    }
    if (status >= 500) {
      return {
        ok: false,
        environment: config.environment,
        message: `MATIAS API no disponible temporalmente (HTTP ${status})`,
      };
    }

    return {
      ok: true,
      environment: config.environment,
      message:
        typeof json.message === "string" && json.message
          ? `Conexión verificada en ${config.environment}: ${json.message}`
          : `Conexión verificada exitosamente en ambiente ${config.environment}`,
    };
  }

  async getDocumentStatus(
    config: Pick<MatiasRuntimeConfig, "environment" | "apiKey" | "companyId">,
    prefix: string,
    number: string,
  ): Promise<MatiasIssueResult | null> {
    try {
      const url = this.buildUrl(config.environment, "/status", config.companyId, {
        prefix,
        number,
      });
      const { status, json } = await this.requestJson(url, config.apiKey, "GET");
      if (status === 404) return null;
      return this.parseMatiasResponse(status, json);
    } catch {
      return null;
    }
  }

  async issuePosInvoice(
    config: MatiasRuntimeConfig,
    input: MatiasPosIssueInput,
  ): Promise<MatiasIssueResult> {
    const { dateStr, timeStr } = formatBogotaDateParts(input.issuedAt);
    const fiscal = this.buildTaxAndLines(input.lines, config.taxType, config.taxRate);
    const payments =
      input.payments.length > 0
        ? input.payments.map((p) => ({
            payment_method_id: 1,
            means_payment_id: PAYMENT_MEANS_MAP[p.method] ?? 10,
            value_paid: p.amountCop.toFixed(2),
          }))
        : [
            {
              payment_method_id: 1,
              means_payment_id: 10,
              value_paid: fiscal.legal_monetary_totals.payable_amount,
            },
          ];

    const notesParts: string[] = [`Comanda #${input.orderNumber}`];
    if (input.discountCop > 0) {
      notesParts.push(`Descuento aplicado: $${input.discountCop}`);
    }
    if (input.tipCop > 0) {
      notesParts.push(`Propina voluntaria (exenta de base gravable): $${input.tipCop}`);
    }

    const body: Record<string, unknown> = {
      type_document_id: 20, // MATIAS POS Electronic Equivalent Document
      resolution_number: config.resolution,
      prefix: config.prefix,
      document_number: String(input.documentNumber),
      date: dateStr,
      time: timeStr,
      graphic_representation: 0,
      send_email: input.customer?.email ? 1 : 0,
      notes: notesParts.join(" | "),
      point_of_sale: {
        owner_name: config.legalName,
        company_name: config.legalName,
        software_name: "BarPOS SaaS",
      },
      customer: this.mapCustomer(input.customer),
      payments,
      tax_totals: fiscal.tax_totals,
      legal_monetary_totals: fiscal.legal_monetary_totals,
      lines: fiscal.lines,
    };

    const url = this.buildUrl(config.environment, "/invoice", config.companyId);
    try {
      const { status, json } = await this.requestJson(url, config.apiKey, "POST", body);
      return this.parseMatiasResponse(status, json);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error de red con MATIAS API";
      return { state: "RETRY", cude: null, qrCode: null, message };
    }
  }

  async issueCreditNote(
    config: MatiasRuntimeConfig,
    input: MatiasCreditNoteInput,
  ): Promise<MatiasIssueResult> {
    const { dateStr, timeStr } = formatBogotaDateParts(new Date());
    const { dateStr: origDateStr } = formatBogotaDateParts(input.originalIssuedAt);
    const fiscal = this.buildTaxAndLines(input.lines, config.taxType, config.taxRate);

    const body: Record<string, unknown> = {
      type_document_id: 5, // MATIAS Credit Note (DIAN 91)
      operation_type_id: 12, // Reference to existing electronic POS document
      prefix: "NC",
      document_number: String(input.creditNoteNumber),
      date: dateStr,
      time: timeStr,
      notes: input.reason,
      billing_reference: {
        number: input.originalNumber,
        uuid: input.originalCude,
        issue_date: origDateStr,
      },
      discrepancy_response: {
        reference_id: input.originalNumber,
        response_code: "2", // Anulación de documento electrónico
        description: input.reason,
      },
      customer: this.mapCustomer(input.customer),
      tax_totals: fiscal.tax_totals,
      legal_monetary_totals: fiscal.legal_monetary_totals,
      lines: fiscal.lines,
    };

    const url = this.buildUrl(config.environment, "/notes/credit", config.companyId);
    try {
      const { status, json } = await this.requestJson(url, config.apiKey, "POST", body);
      return this.parseMatiasResponse(status, json);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error de red emitiendo Nota Crédito";
      return { state: "FAILED", cude: null, qrCode: null, message };
    }
  }
}
