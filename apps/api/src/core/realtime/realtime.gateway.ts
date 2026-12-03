import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { getJwtSecret } from "../auth/jwt-secret.util";

@Injectable()
@WebSocketGateway({
  cors: { origin: true, credentials: true },
  namespace: "/",
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token =
        (client.handshake.auth && (client.handshake.auth as { token?: string }).token) ||
        (client.handshake.headers.authorization || "").replace(/^Bearer\s+/i, "");
      if (!token) throw new Error("no token");
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token, {
        secret: getJwtSecret(this.config),
      });
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: { tenant: true },
      });
      if (!user || !user.isActive || user.tenant.status === "SUSPENDED") {
        throw new Error("invalid user");
      }
      client.data.user = { id: user.id, tenantId: user.tenantId, role: user.role };
      client.join(`tenant:${user.tenantId}`);
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(_client: Socket) {
    // no-op
  }

  emitToTenant(tenantId: string, event: string, payload: unknown) {
    this.server.to(`tenant:${tenantId}`).emit(event, payload);
  }

  disconnectTenant(tenantId: string) {
    this.server?.in(`tenant:${tenantId}`).disconnectSockets(true);
  }
}