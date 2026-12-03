import * as crypto from "crypto";

const PREFIX = "enc:v1:";

function deriveKey(masterKey: string): Buffer {
  return crypto.createHash("sha256").update(masterKey).digest();
}

/**
 * Encrypts sensitive secrets (e.g., MATIAS API key) with AES-256-GCM.
 */
export function encryptSecret(plaintext: string, masterKey: string): string {
  if (!plaintext) return "";
  if (plaintext.startsWith(PREFIX)) return plaintext;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(masterKey), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Decrypts AES-256-GCM secrets. Plain legacy values are returned transparently.
 */
export function decryptSecret(payload: string | null | undefined, masterKey: string): string {
  if (!payload) return "";
  if (!payload.startsWith(PREFIX)) return payload;
  const parts = payload.slice(PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Formato de clave cifrada inválido");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const data = Buffer.from(dataHex, "hex");
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(masterKey), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function maskSecret(value: string | null | undefined, masterKey?: string): string | null {
  if (!value) return null;
  let plain = value;
  if (masterKey && value.startsWith(PREFIX)) {
    try {
      plain = decryptSecret(value, masterKey);
    } catch {
      return "••••••••";
    }
  }
  if (plain.length <= 4) return "••••";
  return `••••${plain.slice(-4)}`;
}

/**
 * Computes the official DIAN Colombia NIT verification digit (Dígito de Verificación).
 */
export function computeNitDv(nitRaw: string): string {
  const digits = nitRaw.replace(/\D/g, "");
  if (!digits) return "0";
  const weights = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  let sum = 0;
  for (let i = 0; i < digits.length && i < weights.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]);
    sum += digit * weights[i];
  }
  const mod = sum % 11;
  return mod > 1 ? String(11 - mod) : String(mod);
}

/**
 * Normalizes a NIT input into { identificationNumber, dv }.
 * Accepts either "900123456" or "900123456-1".
 */
export function normalizeNit(nitRaw: string): { identificationNumber: string; dv: string } {
  const trimmed = nitRaw.trim();
  const hyphenParts = trimmed.split("-");
  if (hyphenParts.length === 2 && /^\d+$/.test(hyphenParts[0].replace(/\D/g, "")) && /^\d$/.test(hyphenParts[1].trim())) {
    return {
      identificationNumber: hyphenParts[0].replace(/\D/g, ""),
      dv: hyphenParts[1].trim(),
    };
  }
  const clean = trimmed.replace(/\D/g, "");
  return {
    identificationNumber: clean,
    dv: computeNitDv(clean),
  };
}
