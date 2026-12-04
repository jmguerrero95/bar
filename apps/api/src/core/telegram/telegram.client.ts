import { Injectable, Logger } from "@nestjs/common";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

interface TelegramApiResponse {
  ok?: boolean;
  description?: string;
}

@Injectable()
export class TelegramClient {
  private readonly logger = new Logger(TelegramClient.name);

  async sendMessage(
    botToken: string,
    chatId: string,
    text: string,
    parseMode: "HTML" | "MarkdownV2" = "HTML",
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanToken = botToken.trim();
    const cleanChatId = chatId.trim();
    if (!cleanToken || !cleanChatId) {
      return { ok: false, error: "Token de bot y Chat ID son requeridos" };
    }

    const url = `https://api.telegram.org/bot${encodeURIComponent(cleanToken)}/sendMessage`;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: cleanChatId,
          text,
          parse_mode: parseMode,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(4000),
      });

      const body = (await response.json().catch(() => ({}))) as TelegramApiResponse;
      if (!response.ok || body.ok === false) {
        const errMsg =
          body.description ??
          `Telegram API respondió HTTP ${response.status}`;
        this.logger.warn(`Telegram sendMessage falló: ${errMsg}`);
        return { ok: false, error: errMsg };
      }

      return { ok: true };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Error de conexión con Telegram";
      this.logger.warn(`Telegram sendMessage error de red/timeout: ${message}`);
      return { ok: false, error: message };
    }
  }

  async testConnection(
    botToken: string,
    chatId: string,
    contextLabel: string,
  ): Promise<{ ok: boolean; message: string }> {
    const timestamp = new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date());

    const msg = [
      `<b>🟢 Conexión Exitosa · Bar Tomadero</b>`,
      `📍 <b>Local:</b> ${escapeHtml(contextLabel)}`,
      `🕒 <b>Hora Colombia:</b> ${escapeHtml(timestamp)}`,
      ``,
      `Las alertas antifraude y cierres de caja ciegos llegarán en tiempo real a este chat ($0 costo).`,
    ].join("\n");

    const res = await this.sendMessage(botToken, chatId, msg, "HTML");
    if (!res.ok) {
      return {
        ok: false,
        message: res.error ?? "No se pudo enviar el mensaje a Telegram",
      };
    }

    return {
      ok: true,
      message: "Mensaje de prueba enviado correctamente a Telegram",
    };
  }
}
