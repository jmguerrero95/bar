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
  cors: { origin: true, credentials: true },
  namespace: "/print-agent",
})
export class PrintAgentGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() server!: Server;

  private readonly activeAgents = new Map<string, Set<string>>();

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
    try {
      const auth = client.handshake.auth as
        | { branchId?: string; token?: string }
        | undefined;
      const branchId = auth?.branchId?.trim();
      const token = auth?.token?.trim();
      if (!branchId || !token) throw new Error("missing credentials");

      const branch = await this.prisma.branch.findUnique({
        where: { id: branchId },
        include: { tenant: { select: { status: true } } },
      });
      if (
        !branch ||
        !branch.isActive ||
        branch.tenant.status === "SUSPENDED" ||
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
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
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
