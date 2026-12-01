import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { CashShiftsController } from "./cash-shifts.controller";
import { CashShiftsService } from "./cash-shifts.service";

@Module({
  imports: [PrismaModule, RealtimeModule],
  controllers: [CashShiftsController],
  providers: [CashShiftsService],
})
export class CashShiftsModule {}