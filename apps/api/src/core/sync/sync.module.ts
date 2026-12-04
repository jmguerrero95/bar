import { Module } from "@nestjs/common";
import { OrdersModule } from "../../modules/orders/orders.module";
import { PaymentsModule } from "../payments/payments.module";
import { SyncService } from "./sync.service";
import { SyncController } from "./sync.controller";

@Module({
  imports: [OrdersModule, PaymentsModule],
  controllers: [SyncController],
  providers: [SyncService],
  exports: [SyncService],
})
export class SyncModule {}
