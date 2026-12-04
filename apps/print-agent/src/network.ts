import * as net from "node:net";

export type NetworkSender = (
  host: string,
  port: number,
  data: Buffer,
  timeoutMs?: number,
) => Promise<void>;

export interface RetryOptions {
  attempts?: number;
  delayMs?: number;
  timeoutMs?: number;
  sender?: NetworkSender;
  logger?: (message: string) => void;
}

export function sendToNetworkPrinter(
  host: string,
  port: number,
  data: Buffer,
  timeoutMs = 5000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;

    const done = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };

    socket.setTimeout(timeoutMs);
    socket.on("timeout", () =>
      done(new Error(`Tiempo de espera agotado conectando a ${host}:${port}`)),
    );
    socket.on("error", (err) => done(err));
    socket.once("close", (hadError) => {
      if (!hadError) done();
    });
    socket.connect(port, host, () => {
      socket.write(data, (writeErr) => {
        if (writeErr) return done(writeErr);
        socket.end();
      });
    });
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendWithRetry(
  host: string,
  port: number,
  data: Buffer,
  options: RetryOptions = {},
): Promise<void> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const delayMs = Math.max(0, options.delayMs ?? 3000);
  const timeoutMs = options.timeoutMs ?? 5000;
  const sender = options.sender ?? sendToNetworkPrinter;
  const log = options.logger ?? ((msg: string) => console.log(msg));

  for (let attempt = 1; attempt <= attempts; attempt++) {
    log(
      `[${new Date().toISOString()}] [PrintAgent] Intento ${attempt}/${attempts} conectando a ${host}:${port}...`,
    );
    try {
      await sender(host, port, data, timeoutMs);
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error de red";
      if (attempt < attempts) {
        log(
          `[${new Date().toISOString()}] [PrintAgent] Fallo intento ${attempt}/${attempts} (${msg}). Reintentando en ${Math.round(delayMs / 1000)}s...`,
        );
        if (delayMs > 0) await wait(delayMs);
      } else {
        throw new Error(
          `Impresora no responde tras ${attempts} intentos (${host}:${port})`,
        );
      }
    }
  }
}
