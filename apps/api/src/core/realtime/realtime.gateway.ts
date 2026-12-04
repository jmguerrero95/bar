import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { getJwtSecret } from "../auth/jwt-secret.util";
import { getGatewayCorsOriginOption } from "../config/env-security.util";

interface SocketUserData {
  id: string;
  tenantId: string;
  role: string;
  allBranches: boolean;
}

@Injectable()
@WebSocketGateway({
  cors: { origin: getGatewayCorsOriginOption(), credentials: true },
  namespace: "/",
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private async resolveAccessibleBranchId(
    user: SocketUserData,
    requestedBranchId?: string,
  ): Promise<string | null> {
    if (user.allBranches) {
      const branch = requestedBranchId
        ? await this.prisma.branch.findFirst({
            where: {
              id: requestedBranchId,
              tenantId: user.tenantId,
              isActive: true,
            },
            select: { id: true },
          })
        : await this.prisma.branch.findFirst({
            where: { tenantId: user.tenantId, isActive: true },
            orderBy: { createdAt: "asc" },
            select: { id: true },
          });
      return branch?.id ?? null;
    }

    const assignment = requestedBranchId
      ? await this.prisma.userBranch.findFirst({
          where: {
            tenantId: user.tenantId,
            userId: user.id,
            branchId: requestedBranchId,
            branch: { isActive: true },
          },
          select: { branchId: true },
        })
      : await this.prisma.userBranch.findFirst({
          where: {
            tenantId: user.tenantId,
            userId: user.id,
            branch: { isActive: true },
          },
          orderBy: { createdAt: "asc" },
          select: { branchId: true },
        });
    return assignment?.branchId ?? null;
  }

  async handleConnection(client: Socket) {
    try {
      const auth = client.handshake.auth as { token?: string; branchId?: string } | undefined;
      const token =
        auth?.token ||
        (client.handshake.headers.authorization || "").replace(/^Bearer\s+/i, "");
      if (!token) throw new Error("no token");
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        isPlatformAdmin?: boolean;
      }>(token, {
        secret: getJwtSecret(this.config),
      });
      if (payload.isPlatformAdmin === true) throw new Error("invalid token");

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: { tenant: true },
      });
      if (
        !user ||
        !user.isActive ||
        user.tenant.status === "SUSPENDED" ||
        (user.tenant.subscriptionEndsAt &&
          user.tenant.subscriptionEndsAt.getTime() < Date.now())
      ) {
        throw new Error("invalid user");
      }

      const socketUser: SocketUserData = {
        id: user.id,
        tenantId: user.tenantId,
        role: user.role,
        allBranches: user.allBranches,
      };
      const branchId = await this.resolveAccessibleBranchId(
        socketUser,
        auth?.branchId,
      );
      if (!branchId) throw new Error("no branch");

      client.data.user = socketUser;
      client.data.branchId = branchId;
      await client.join(`tenant:${user.tenantId}`);
      await client.join(`user:${user.id}`);
      await client.join(`tenant:${user.tenantId}:branch:${branchId}`);
      if (user.role === "OWNER" && user.allBranches) {
        await client.join(`tenant:${user.tenantId}:hq`);
      }
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(_client: Socket) {
    // no-op
  }

  @SubscribeMessage("branch:switch")
  async handleBranchSwitch(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { branchId?: string },
  ) {
    const cachedUser = client.data.user as SocketUserData | undefined;
    if (!cachedUser || !body?.branchId) {
      return { ok: false };
    }

    const fresh = await this.prisma.user.findUnique({
      where: { id: cachedUser.id },
      include: { tenant: true },
    });
    if (
      !fresh ||
      !fresh.isActive ||
      fresh.tenant.status === "SUSPENDED" ||
      (fresh.tenant.subscriptionEndsAt &&
        fresh.tenant.subscriptionEndsAt.getTime() < Date.now())
    ) {
      client.disconnect(true);
      return { ok: false, error: "Sesión inválida" };
    }

    const freshUser: SocketUserData = {
      id: fresh.id,
      tenantId: fresh.tenantId,
      role: fresh.role,
      allBranches: fresh.allBranches,
    };
    client.data.user = freshUser;

    const nextBranchId = await this.resolveAccessibleBranchId(
      freshUser,
      body.branchId,
    );
    if (!nextBranchId) {
      return { ok: false, error: "Sin acceso a la sede" };
    }

    const previousBranchId = client.data.branchId as string | undefined;
    if (previousBranchId && previousBranchId !== nextBranchId) {
      await client.leave(`tenant:${freshUser.tenantId}:branch:${previousBranchId}`);
    }
    await client.join(`tenant:${freshUser.tenantId}:branch:${nextBranchId}`);
    client.data.branchId = nextBranchId;
    return { ok: true, branchId: nextBranchId };
  }

  emitToTenant(tenantId: string, event: string, payload: unknown) {
    this.server?.to(`tenant:${tenantId}`).emit(event, payload);
  }

  emitToBranch(tenantId: string, branchId: string, event: string, payload: unknown) {
    this.server?.to(`tenant:${tenantId}:branch:${branchId}`).emit(event, payload);
  }

  emitToHq(tenantId: string, event: string, payload: unknown) {
    this.server?.to(`tenant:${tenantId}:hq`).emit(event, payload);
  }

  disconnectTenant(tenantId: string) {
    this.server?.in(`tenant:${tenantId}`).disconnectSockets(true);
  }

  disconnectUser(userId: string) {
    this.server?.in(`user:${userId}`).disconnectSockets(true);
  }
}
