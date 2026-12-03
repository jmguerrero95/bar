import { Global, Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { AuditModule } from "../audit/audit.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { PrintingController } from "./printing.controller";
import { PrintingService } from "./printing.service";

@Global()
@Module({
  imports: [PrismaModule, AuditModule, RealtimeModule],
  controllers: [PrintingController],
  providers: [PrintingService],
  exports: [PrintingService],
})
export class PrintingModule {}
