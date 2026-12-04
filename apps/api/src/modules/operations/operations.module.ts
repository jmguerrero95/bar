import { Module } from "@nestjs/common";
import { PrismaModule } from "../../core/prisma/prisma.module";
import { RealtimeModule } from "../../core/realtime/realtime.module";
import { AuditModule } from "../../core/audit/audit.module";
import { BarInventoryService } from "./bar-inventory.service";
import { PriceRulesService } from "./price-rules.service";
import { BottleKeepService } from "./bottle-keep.service";
import { TableCallsService } from "./table-calls.service";
import { TipsService } from "./tips.service";
import { OperationsController } from "./operations.controller";

@Module({
  imports: [PrismaModule, RealtimeModule, AuditModule],
  controllers: [OperationsController],
  providers: [
    BarInventoryService,
    PriceRulesService,
    BottleKeepService,
    TableCallsService,
    TipsService,
  ],
  exports: [
    BarInventoryService,
    PriceRulesService,
    BottleKeepService,
    TableCallsService,
    TipsService,
  ],
})
export class OperationsModule {}
