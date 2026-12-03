import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { AuditModule } from "../audit/audit.module";
import { PrintingModule } from "../printing/printing.module";
import { CoversService } from "./covers.service";
import { CoversController } from "./covers.controller";

@Module({
  imports: [PrismaModule, RealtimeModule, AuditModule, PrintingModule],
  controllers: [CoversController],
  providers: [CoversService],
  exports: [CoversService],
})
export class CoversModule {}
