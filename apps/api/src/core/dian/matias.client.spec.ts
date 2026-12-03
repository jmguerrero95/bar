import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeNitDv, decryptSecret, encryptSecret, normalizeNit } from "./crypto.util";
import { MatiasClient, type MatiasRuntimeConfig } from "./matias.client";

const baseConfig: MatiasRuntimeConfig = {
  environment: "SANDBOX",
  apiKey: "matias-test-key-123",
  companyId: "company-uuid-999",
  legalName: "Bar La Rockola S.A.S.",
  nit: "901234567-1",
  taxType: "ICO",
  taxRate: 8,
  prefix: "POS",
  resolution: "18764000001234",
};

describe("DIAN Crypto & NIT helpers", () => {
  it("cifra y descifra secretos con AES-256-GCM y calcula DV DIAN exacto", () => {
    const encrypted = encryptSecret("secret-token-xyz", "master-key-12345");
    expect(encrypted.startsWith("enc:v1:")).toBe(true);
    expect(encrypted).not.toContain("secret-token-xyz");
    expect(decryptSecret(encrypted, "master-key-12345")).toBe("secret-token-xyz");

    // Known Colombian DIAN NIT check digits
    expect(computeNitDv("860002964")).toBe("4");
    expect(normalizeNit("901234567-1")).toEqual({
      identificationNumber: "901234567",
      dv: "1",
    });
  });
});

describe("MatiasClient", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("emite POS Electrónico (type_document_id 20) con ICO 8% incluido y ?client_uuid=", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          IsValid: true,
          XmlDocumentKey: "cude-abc-123",
          QrCode: "https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=cude-abc-123",
          message: "Documento validado",
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const client = new MatiasClient();
    const res = await client.issuePosInvoice(baseConfig, {
      documentNumber: 42,
      issuedAt: new Date("2026-12-05T20:00:00.000Z"),
      lines: [
        { code: "p1", description: "Cubeta x6 Poker", quantity: 1, grossTotalCop: 27000 },
      ],
      payments: [{ method: "NEQUI", amountCop: 29700 }],
      tipCop: 2700,
      discountCop: 0,
      orderNumber: 12,
      customer: null,
    });

    expect(res.state).toBe("ISSUED");
    expect(res.cude).toBe("cude-abc-123");
    expect(capturedUrl).toContain("https://sandbox-api.matias-api.com/invoice");
    expect(capturedUrl).toContain("client_uuid=company-uuid-999");
    expect(capturedBody.type_document_id).toBe(20);
    expect(capturedBody.point_of_sale).toMatchObject({
      owner_name: "Bar La Rockola S.A.S.",
    });
    // 27.000 / 1.08 = 25.000 base + 2.000 ICO (propina 2.700 NO entra en base gravable)
    expect(capturedBody.legal_monetary_totals).toEqual({
      line_extension_amount: "25000.00",
      tax_exclusive_amount: "25000.00",
      tax_inclusive_amount: "27000.00",
      payable_amount: "27000.00",
    });
  });

  it("retorna PENDING_VALIDATION ante StatusCode 98 sin marcar error permanente", async () => {
    global.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          StatusCode: "98",
          StatusDescription: "Documento en validación DIAN",
        }),
        { status: 202 },
      ),
    ) as typeof fetch;

    const client = new MatiasClient();
    const res = await client.issuePosInvoice(baseConfig, {
      documentNumber: 43,
      issuedAt: new Date(),
      lines: [{ code: "p1", description: "Poker", quantity: 1, grossTotalCop: 5400 }],
      payments: [{ method: "CASH", amountCop: 5400 }],
      tipCop: 0,
      discountCop: 0,
      orderNumber: 13,
    });

    expect(res.state).toBe("PENDING_VALIDATION");
  });

  it("emite Nota Crédito con type_document_id 5 y billing_reference original", async () => {
    let capturedBody: Record<string, unknown> = {};
    global.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          IsValid: true,
          XmlDocumentKey: "cude-nc-999",
          message: "NC emitida",
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const client = new MatiasClient();
    const res = await client.issueCreditNote(baseConfig, {
      creditNoteNumber: 42,
      originalNumber: "POS-42",
      originalCude: "cude-abc-123",
      originalIssuedAt: new Date("2026-12-05T20:00:00.000Z"),
      reason: "Devolución total",
      lines: [{ code: "p1", description: "Cubeta x6 Poker", quantity: 1, grossTotalCop: 27000 }],
    });

    expect(res.state).toBe("ISSUED");
    expect(res.cude).toBe("cude-nc-999");
    expect(capturedBody.type_document_id).toBe(5);
    expect(capturedBody.operation_type_id).toBe(12);
    expect(capturedBody.billing_reference).toMatchObject({
      number: "POS-42",
      uuid: "cude-abc-123",
    });
  });
});
