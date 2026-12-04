import { Module } from "@nestjs/common";
import { PrismaModule } from "../../core/prisma/prisma.module";
import { RealtimeModule } from "../../core/realtime/realtime.module";
import { AuditModule } from "../../core/audit/audit.module";
import { TablesController } from "./tables.controller";
import { TablesService } from "./tables.service";
import { ZonesController } from "./zones.controller";
import { ZonesService } from "./zones.service";

@Module({
  imports: [PrismaModule, RealtimeModule, AuditModule],
  controllers: [TablesController, ZonesController],
  providers: [TablesService, ZonesService],
})
export class TablesModule {}