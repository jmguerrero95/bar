import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { PrismaModule } from "./core/prisma/prisma.module";
import { AuthModule } from "./core/auth/auth.module";
import { BranchesModule } from "./core/branches/branches.module";
import { PrintingModule } from "./core/printing/printing.module";
import { CashShiftsModule } from "./core/cash-shifts/cash-shifts.module";
import { CatalogModule } from "./core/catalog/catalog.module";
import { RealtimeModule } from "./core/realtime/realtime.module";
import { AuditModule } from "./core/audit/audit.module";
import { UsersModule } from "./core/users/users.module";
import { PlatformModule } from "./core/platform/platform.module";
import { TablesModule } from "./modules/tables/tables.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { PaymentsModule } from "./core/payments/payments.module";
import { KdsModule } from "./modules/kds/kds.module";
import { DashboardModule } from "./modules/dashboard/dashboard.module";
import { ReportsModule } from "./modules/reports/reports.module";
import { HqModule } from "./modules/hq/hq.module";
import { DianModule } from "./core/dian/dian.module";
import { CustomersModule } from "./core/customers/customers.module";
import { PurchasesModule } from "./core/purchases/purchases.module";
import { CoversModule } from "./core/covers/covers.module";
import { PromotersModule } from "./core/promoters/promoters.module";
import { PublicMenuModule } from "./modules/public-menu/public-menu.module";
import { TelegramModule } from "./core/telegram/telegram.module";
import { SyncModule } from "./core/sync/sync.module";
import { EventsModule } from "./modules/events/events.module";
import { ReservationsModule } from "./modules/reservations/reservations.module";
import { OperationsModule } from "./modules/operations/operations.module";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    PrismaModule,
    RealtimeModule,
    AuditModule,
    TelegramModule,
    DianModule,
    CustomersModule,
    PurchasesModule,
    CoversModule,
    PromotersModule,
    PublicMenuModule,
    SyncModule,
    BranchesModule,
    PrintingModule,
    AuthModule,
    CashShiftsModule,
    CatalogModule,
    UsersModule,
    TablesModule,
    OrdersModule,
    PaymentsModule,
    KdsModule,
    DashboardModule,
    ReportsModule,
    HqModule,
    EventsModule,
    ReservationsModule,
    OperationsModule,
    PlatformModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
