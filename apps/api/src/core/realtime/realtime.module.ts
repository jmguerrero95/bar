import { Global, Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeGateway } from "./realtime.gateway";
import { PrintAgentGateway } from "./print-agent.gateway";
import { getJwtSecret } from "../auth/jwt-secret.util";

@Global()
@Module({
  imports: [
    PrismaModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: getJwtSecret(config),
        signOptions: { expiresIn: "7d" },
      }),
    }),
  ],
  providers: [RealtimeGateway, PrintAgentGateway],
  exports: [RealtimeGateway, PrintAgentGateway],
})
export class RealtimeModule {}
