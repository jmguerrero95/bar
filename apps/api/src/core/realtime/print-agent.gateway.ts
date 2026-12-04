import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { Injectable } from "@nestjs/common";
import { Server, Socket } from "socket.io";
import * as crypto from "crypto";
import { SOCKET_EVENTS } from "@app/shared";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "./realtime.gateway";
import { getGatewayCorsOriginOption } from "../config/env-security.util";

export interface DispatchedPrintJob {
  jobId: string;
  kind: string;
  printer: {
    id: string;
    name: string;
    type: string;
    host: string | null;
    port: number;
    widthMm: number;
    openCashDrawer: boolean;
  };
  payload: unknown;
}

@Injectable()
@WebSocketGateway({
  cors: { origin: getGatewayCorsOriginOption(), credentials: true },
  namespace: "/print-agent",
})
export class PrintAgentGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() server!: Server;

  private readonly activeAgents = new Map<string, Set<string>>();
  private readonly handshakePromises = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private sha256(value: string): string {
    return crypto.createHash("sha256").update(value).digest("hex");
  }

  private safeEqualHex(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  }

  async handleConnection(client: Socket) {
    const authPromise = (async () => {
      try {
        const auth = client.handshake.auth as
          | { branchId?: string; token?: string }
          | undefined;
        const branchId = auth?.branchId?.trim();
        const token = auth?.token?.trim();
        if (!branchId || !token) throw new Error("missing credentials");

        const branch = await this.prisma.branch.findUnique({
          where: { id: branchId },
          include: {
            tenant: { select: { status: true, subscriptionEndsAt: true } },
          },
        });
        const subExpired =
          branch?.tenant.subscriptionEndsAt &&
          branch.tenant.subscriptionEndsAt < new Date();
        if (
          !branch ||
          !branch.isActive ||
          branch.tenant.status === "SUSPENDED" ||
          subExpired ||
          !branch.printAgentTokenHash
        ) {
          throw new Error("invalid branch");
        }

        const incomingHash = this.sha256(token);
        if (!this.safeEqualHex(incomingHash, branch.printAgentTokenHash)) {
          throw new Error("invalid token");
        }

        client.data.branchId = branch.id;
        client.data.tenantId = branch.tenantId;
        await client.join(`agent:${branch.id}`);

        if (!this.activeAgents.has(branch.id)) {
          this.activeAgents.set(branch.id, new Set());
        }
        this.activeAgents.get(branch.id)!.add(client.id);

        this.realtime.emitToBranch(
          branch.tenantId,
          branch.id,
          SOCKET_EVENTS.PRINTER_STATUS,
          { branchId: branch.id, online: true },
        );

        void this.replayPendingJobs(branch.tenantId, branch.id).catch(() => {});
      } catch {
        client.disconnect();
      }
    })();

    // EN: Register handshake barrier BEFORE awaiting so early print:ack packets wait until branch auth completes,
    //     then replay up to 25 pending jobs from the last 15 minutes once the local spooler comes online.
    // ES: Registra la barrera de handshake antes de validar para que ACKs tempranos esperen la auth de sede;
    //     al conectar, reenvía hasta 25 trabajos pendientes de los últimos 15 minutos al spooler local.
    this.handshakePromises.set(client.id, authPromise);
    try {
      await authPromise;
    } finally {
      this.handshakePromises.delete(client.id);
    }
  }

  private async replayPendingJobs(tenantId: string, branchId: string): Promise<void> {
    if (!this.isAgentOnline(branchId)) return;
    const cutoff = new Date(Date.now() - 15 * 60 * 1000);
    const pendingJobs = await this.prisma.printJob.findMany({
      where: {
        tenantId,
        branchId,
        status: "PENDING",
        createdAt: { gte: cutoff },
      },
      include: { printer: true },
      orderBy: { createdAt: "asc" },
      take: 25,
    });

    for (const job of pendingJobs) {
      if (!job.printer || !job.printer.isActive || job.printer.type === "BROWSER") {
        continue;
      }
      const sent = this.dispatchPrintJob(branchId, {
        jobId: job.id,
        kind: job.kind,
        printer: {
          id: job.printer.id,
          name: job.printer.name,
          type: job.printer.type,
          host: job.printer.host,
          port: job.printer.port,
          widthMm: job.printer.widthMm,
          openCashDrawer: job.printer.openCashDrawer,
        },
        payload: job.payload,
      });
      if (sent) {
        await this.prisma.printJob.updateMany({
          where: { id: job.id, status: "PENDING" },
          data: { status: "SENT", error: null },
        });
      }
    }
  }

  disconnectBranch(branchId: string): void {
    this.server?.in(`agent:${branchId}`).disconnectSockets(true);
    this.activeAgents.delete(branchId);
  }

  handleDisconnect(client: Socket) {
    this.handshakePromises.delete(client.id);
    const branchId = client.data.branchId as string | undefined;
    const tenantId = client.data.tenantId as string | undefined;
    if (!branchId) return;

    const set = this.activeAgents.get(branchId);
    if (!set) return;
    set.delete(client.id);
    if (set.size === 0) {
      this.activeAgents.delete(branchId);
      if (tenantId) {
        this.realtime.emitToBranch(
          tenantId,
          branchId,
          SOCKET_EVENTS.PRINTER_STATUS,
          { branchId, online: false },
        );
      }
    }
  }

  isAgentOnline(branchId: string): boolean {
    const set = this.activeAgents.get(branchId);
    return Boolean(set && set.size > 0);
  }

  dispatchPrintJob(branchId: string, job: DispatchedPrintJob): boolean {
    if (!this.isAgentOnline(branchId)) return false;
    this.server?.to(`agent:${branchId}`).emit(SOCKET_EVENTS.PRINT_JOB, job);
    return true;
  }

  @SubscribeMessage(SOCKET_EVENTS.PRINT_ACK)
  async handlePrintAck(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: { jobId?: string; status?: "PRINTED" | "FAILED"; error?: string },
  ) {
    const pendingHandshake = this.handshakePromises.get(client.id);
    if (pendingHandshake) {
      await pendingHandshake;
    }

    const branchId = client.data.branchId as string | undefined;
    const tenantId = client.data.tenantId as string | undefined;
    if (!branchId || !tenantId || !body?.jobId || !body.status) {
      return { ok: false };
    }

    const job = await this.prisma.printJob.findFirst({
      where: { id: body.jobId, branchId, tenantId },
    });
    if (!job) return { ok: false };

    const nextStatus = body.status === "PRINTED" ? "PRINTED" : "FAILED";
    await this.prisma.printJob.update({
      where: { id: job.id },
      data: {
        status: nextStatus,
        error: body.error ?? null,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.PRINT_ACK, {
      jobId: job.id,
      status: nextStatus,
      error: body.error ?? null,
    });
    return { ok: true };
  }
}
