import { Module } from "@nestjs/common";
import { PrismaModule } from "../../core/prisma/prisma.module";
import { RealtimeModule } from "../../core/realtime/realtime.module";
import { TablesController } from "./tables.controller";
import { TablesService } from "./tables.service";

@Module({
  imports: [PrismaModule, RealtimeModule],
  controllers: [TablesController],
  providers: [TablesService],
})
export class TablesModule {}