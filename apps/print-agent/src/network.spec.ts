import { describe, expect, it, vi } from "vitest";
import { sendWithRetry } from "./network";

describe("PrintAgent network retry", () => {
  it("completa en el primer intento sin reintentar", async () => {
    const sender = vi.fn().mockResolvedValue(undefined);
    const logger = vi.fn();

    await sendWithRetry("192.168.1.50", 9100, Buffer.from("test"), {
      attempts: 3,
      delayMs: 0,
      sender,
      logger,
    });

    expect(sender).toHaveBeenCalledTimes(1);
    expect(logger).toHaveBeenCalledWith(
      expect.stringContaining("[PrintAgent] Intento 1/3 conectando a 192.168.1.50:9100..."),
    );
  });

  it("reintenta tras errores ECONNREFUSED y tiene éxito en el segundo intento", async () => {
    const err = Object.assign(new Error("connect ECONNREFUSED 192.168.1.50:9100"), {
      code: "ECONNREFUSED",
    });
    const sender = vi
      .fn()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce(undefined);
    const logger = vi.fn();

    await sendWithRetry("192.168.1.50", 9100, Buffer.from("test"), {
      attempts: 3,
      delayMs: 0,
      sender,
      logger,
    });

    expect(sender).toHaveBeenCalledTimes(2);
    expect(logger).toHaveBeenCalledWith(
      expect.stringContaining("[PrintAgent] Intento 2/3 conectando a 192.168.1.50:9100..."),
    );
  });

  it("falla tras 3 intentos con el mensaje claro incluyendo host y puerto", async () => {
    const err = Object.assign(new Error("connect ETIMEDOUT"), {
      code: "ETIMEDOUT",
    });
    const sender = vi.fn().mockRejectedValue(err);
    const logger = vi.fn();

    await expect(
      sendWithRetry("192.168.1.50", 9100, Buffer.from("test"), {
        attempts: 3,
        delayMs: 0,
        sender,
        logger,
      }),
    ).rejects.toThrow("Impresora no responde tras 3 intentos (192.168.1.50:9100)");

    expect(sender).toHaveBeenCalledTimes(3);
  });
});
