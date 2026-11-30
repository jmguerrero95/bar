import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "./core/prisma/prisma.module";
import { AuthModule } from "./core/auth/auth.module";
import { CashShiftsModule } from "./core/cash-shifts/cash-shifts.module";
import { CatalogModule } from "./core/catalog/catalog.module";
import { RealtimeModule } from "./core/realtime/realtime.module";
import { TablesModule } from "./modules/tables/tables.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { PaymentsModule } from "./core/payments/payments.module";
import { KdsModule } from "./modules/kds/kds.module";
import { DashboardModule } from "./modules/dashboard/dashboard.module";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    CashShiftsModule,
    CatalogModule,
    RealtimeModule,
    TablesModule,
    OrdersModule,
    PaymentsModule,
    KdsModule,
    DashboardModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}