import "dotenv/config";
import { io } from "socket.io-client";
import {
  buildEscPosBuffer,
  renderEscPosPreview,
  type PrintJobDispatch,
} from "./escpos";
import { sendWithRetry } from "./network";

const RAW_API_URL = (process.env.API_URL ?? "http://localhost:8088").trim().replace(/\/+$/, "");
const BRANCH_ID = (process.env.BRANCH_ID ?? "").trim();
const AGENT_TOKEN = (process.env.AGENT_TOKEN ?? "").trim();
const DRY_RUN = process.env.DRY_RUN === "true";
const ALLOW_INSECURE_TLS = process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0";
const MAX_PENDING_PER_PRINTER = 100;

if (!BRANCH_ID || !AGENT_TOKEN) {
  console.error("[PrintAgent] Faltan variables de entorno BRANCH_ID o AGENT_TOKEN");
  process.exit(1);
}

function normalizeNamespaceUrl(baseUrl: string): string {
  // Socket.io accepts https:// and wss:// natively when connecting to namespace /print-agent
  if (baseUrl.endsWith("/print-agent")) return baseUrl;
  return `${baseUrl}/print-agent`;
}

const targetUrl = normalizeNamespaceUrl(RAW_API_URL);

const socket = io(targetUrl, {
  auth: { branchId: BRANCH_ID, token: AGENT_TOKEN },
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionDelay: 2000,
  reconnectionDelayMax: 10000,
  reconnectionAttempts: Infinity,
  rejectUnauthorized: !ALLOW_INSECURE_TLS,
});

const printerQueues = new Map<string, PrintJobDispatch[]>();
const activePrinterWorkers = new Map<string, Promise<void>>();
let shuttingDown = false;

function getPrinterQueueKey(printer: PrintJobDispatch["printer"]): string {
  if (printer.type === "NETWORK" && printer.host) {
    return `${printer.host}:${printer.port || 9100}`;
  }
  return printer.id;
}

async function processJob(job: PrintJobDispatch): Promise<void> {
  console.log(
    `[${new Date().toISOString()}] [PrintAgent] Procesando jobId=${job.jobId} kind=${job.kind} printer=${job.printer.name}`,
  );
  try {
    const buffer = buildEscPosBuffer(job);
    if (DRY_RUN || job.printer.type === "BROWSER") {
      console.log(
        "--- PREVIEW ESC/POS ---\n" +
          renderEscPosPreview(job) +
          "\n-----------------------",
      );
    } else if (job.printer.type === "NETWORK") {
      if (!job.printer.host) {
        throw new Error("La impresora de red no tiene IP/host configurado");
      }
      await sendWithRetry(job.printer.host, job.printer.port || 9100, buffer, {
        attempts: 3,
        delayMs: 3000,
        timeoutMs: 5000,
      });
    } else {
      throw new Error(
        `Tipo de impresora '${job.printer.type}' requiere configuración de red o DRY_RUN`,
      );
    }

    socket.emit("print:ack", { jobId: job.jobId, status: "PRINTED" });
    console.log(
      `[${new Date().toISOString()}] [PrintAgent] Trabajo ${job.jobId} completado (PRINTED)`,
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error desconocido de impresión";
    console.error(
      `[${new Date().toISOString()}] [PrintAgent] Error imprimiendo ${job.jobId}: ${message}`,
    );
    socket.emit("print:ack", {
      jobId: job.jobId,
      status: "FAILED",
      error: message,
    });
  }
}

function drainPrinterQueue(queueKey: string): void {
  if (activePrinterWorkers.has(queueKey)) return;

  const worker = (async () => {
    try {
      while (true) {
        const queue = printerQueues.get(queueKey);
        const nextJob = queue?.shift();
        if (!nextJob) {
          printerQueues.delete(queueKey);
          break;
        }
        await processJob(nextJob);
      }
    } finally {
      activePrinterWorkers.delete(queueKey);
      const remaining = printerQueues.get(queueKey);
      if (remaining && remaining.length > 0) {
        drainPrinterQueue(queueKey);
      }
    }
  })();

  activePrinterWorkers.set(queueKey, worker);
}

socket.on("connect", () => {
  console.log(
    `[${new Date().toISOString()}] [PrintAgent] Conectado a ${targetUrl} (sede=${BRANCH_ID}, dryRun=${DRY_RUN})`,
  );
});

socket.on("connect_error", (err) => {
  console.error(
    `[${new Date().toISOString()}] [PrintAgent] Error de conexión: ${err.message}`,
  );
});

socket.on("disconnect", (reason) => {
  console.warn(`[${new Date().toISOString()}] [PrintAgent] Desconectado: ${reason}`);
});

socket.on("print:job", (job: PrintJobDispatch) => {
  if (shuttingDown) {
    socket.emit("print:ack", {
      jobId: job.jobId,
      status: "FAILED",
      error: "Agente de impresión reiniciándose",
    });
    return;
  }

  const key = getPrinterQueueKey(job.printer);
  let queue = printerQueues.get(key);
  if (!queue) {
    queue = [];
    printerQueues.set(key, queue);
  }

  if (queue.length >= MAX_PENDING_PER_PRINTER) {
    const errorMsg = `Cola de impresora llena (${MAX_PENDING_PER_PRINTER} trabajos pendientes)`;
    console.error(`[PrintAgent] ${errorMsg} jobId=${job.jobId}`);
    socket.emit("print:ack", {
      jobId: job.jobId,
      status: "FAILED",
      error: errorMsg,
    });
    return;
  }

  queue.push(job);
  drainPrinterQueue(key);
});

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[PrintAgent] Recibida señal ${signal}; drenando trabajos en curso...`);

  const inFlight = Array.from(activePrinterWorkers.values());
  if (inFlight.length > 0) {
    await Promise.race([
      Promise.allSettled(inFlight),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  }
  socket.disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
