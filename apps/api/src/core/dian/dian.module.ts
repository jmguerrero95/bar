import { Global, Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { AuditModule } from "../audit/audit.module";
import { MatiasClient } from "./matias.client";
import { DianService } from "./dian.service";
import { DianController } from "./dian.controller";

@Global()
@Module({
  imports: [PrismaModule, RealtimeModule, AuditModule],
  controllers: [DianController],
  providers: [MatiasClient, DianService],
  exports: [MatiasClient, DianService],
})
export class DianModule {}
