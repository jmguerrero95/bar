import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { AuditModule } from "../audit/audit.module";
import { getJwtSecret } from "../auth/jwt-secret.util";
import { PlatformController } from "./platform.controller";
import { PlatformService } from "./platform.service";
import { SuperAdminGuard } from "./super-admin.guard";

@Module({
  imports: [
    PrismaModule,
    RealtimeModule,
    AuditModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: getJwtSecret(config),
        signOptions: { expiresIn: "12h" },
      }),
    }),
  ],
  controllers: [PlatformController],
  providers: [PlatformService, SuperAdminGuard],
})
export class PlatformModule {}
