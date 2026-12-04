import { Module } from "@nestjs/common";
import { PrismaModule } from "../../core/prisma/prisma.module";
import { RealtimeModule } from "../../core/realtime/realtime.module";
import { AuditModule } from "../../core/audit/audit.module";
import { PrintingModule } from "../../core/printing/printing.module";
import { TelegramModule } from "../../core/telegram/telegram.module";
import { EventsController } from "./events.controller";
import { EventsService } from "./events.service";

@Module({
  imports: [
    PrismaModule,
    RealtimeModule,
    AuditModule,
    PrintingModule,
    TelegramModule,
  ],
  controllers: [EventsController],
  providers: [EventsService],
  exports: [EventsService],
})
export class EventsModule {}
