import { Module } from "@nestjs/common";
import { PrismaModule } from "../../core/prisma/prisma.module";
import { RealtimeModule } from "../../core/realtime/realtime.module";
import { KdsController } from "./kds.controller";
import { KdsService } from "./kds.service";

@Module({
  imports: [PrismaModule, RealtimeModule],
  controllers: [KdsController],
  providers: [KdsService],
})
export class KdsModule {}