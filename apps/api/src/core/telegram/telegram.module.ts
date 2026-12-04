import { Global, Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { TelegramClient } from "./telegram.client";
import { TelegramService } from "./telegram.service";
import { TelegramController } from "./telegram.controller";

@Global()
@Module({
  imports: [AuditModule],
  controllers: [TelegramController],
  providers: [TelegramClient, TelegramService],
  exports: [TelegramService],
})
export class TelegramModule {}
