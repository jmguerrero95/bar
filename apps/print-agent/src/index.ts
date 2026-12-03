import "dotenv/config";
import * as net from "node:net";
import { io } from "socket.io-client";
import {
  buildEscPosBuffer,
  renderEscPosPreview,
  type PrintJobDispatch,
} from "./escpos";

const API_URL = (process.env.API_URL ?? "http://localhost:8088").replace(/\/$/, "");
const BRANCH_ID = process.env.BRANCH_ID ?? "";
const AGENT_TOKEN = process.env.AGENT_TOKEN ?? "";
const DRY_RUN = process.env.DRY_RUN === "true";

if (!BRANCH_ID || !AGENT_TOKEN) {
  console.error("[print-agent] Faltan variables de entorno BRANCH_ID o AGENT_TOKEN");
  process.exit(1);
}

function sendToNetworkPrinter(host: string, port: number, data: Buffer): Promise<void> {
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

    socket.setTimeout(5000);
    socket.on("timeout", () => done(new Error(`Tiempo de espera agotado conectando a ${host}:${port}`)));
    socket.on("error", (err) => done(err));
    socket.connect(port, host, () => {
      socket.write(data, (writeErr) => {
        if (writeErr) return done(writeErr);
        socket.end(() => done());
      });
    });
  });
}

const socket = io(`${API_URL}/print-agent`, {
  auth: { branchId: BRANCH_ID, token: AGENT_TOKEN },
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionDelay: 2000,
});

socket.on("connect", () => {
  console.log(
    `[print-agent] Conectado a ${API_URL}/print-agent (sede=${BRANCH_ID}, dryRun=${DRY_RUN})`,
  );
});

socket.on("connect_error", (err) => {
  console.error(`[print-agent] Error de conexión: ${err.message}`);
});

socket.on("disconnect", (reason) => {
  console.warn(`[print-agent] Desconectado: ${reason}`);
});

socket.on("print:job", async (job: PrintJobDispatch) => {
  console.log(
    `[print-agent] Trabajo recibido jobId=${job.jobId} kind=${job.kind} printer=${job.printer.name}`,
  );
  try {
    const buffer = buildEscPosBuffer(job);
    if (DRY_RUN || job.printer.type === "BROWSER") {
      console.log("--- PREVIEW ESC/POS ---\n" + renderEscPosPreview(job) + "\n-----------------------");
    } else if (job.printer.type === "NETWORK") {
      if (!job.printer.host) {
        throw new Error("La impresora de red no tiene IP/host configurado");
      }
      await sendToNetworkPrinter(job.printer.host, job.printer.port || 9100, buffer);
    } else {
      throw new Error(`Tipo de impresora '${job.printer.type}' requiere configuración de red o DRY_RUN`);
    }

    socket.emit("print:ack", { jobId: job.jobId, status: "PRINTED" });
    console.log(`[print-agent] Trabajo ${job.jobId} completado (PRINTED)`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error desconocido de impresión";
    console.error(`[print-agent] Error imprimiendo ${job.jobId}: ${message}`);
    socket.emit("print:ack", {
      jobId: job.jobId,
      status: "FAILED",
      error: message,
    });
  }
});
