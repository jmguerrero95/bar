import { Module } from "@nestjs/common";
import { PrismaModule } from "../../core/prisma/prisma.module";
import { RealtimeModule } from "../../core/realtime/realtime.module";
import { PublicMenuService } from "./public-menu.service";
import { PublicMenuController } from "./public-menu.controller";

@Module({
  imports: [PrismaModule, RealtimeModule],
  controllers: [PublicMenuController],
  providers: [PublicMenuService],
})
export class PublicMenuModule {}
