import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { PrismaModule } from "./core/prisma/prisma.module";
import { AuthModule } from "./core/auth/auth.module";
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
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    PrismaModule,
    AuthModule,
    CashShiftsModule,
    CatalogModule,
    RealtimeModule,
    AuditModule,
    UsersModule,
    TablesModule,
    OrdersModule,
    PaymentsModule,
    KdsModule,
    DashboardModule,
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
