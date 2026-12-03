import { Module } from "@nestjs/common";
import { PrismaModule } from "../../core/prisma/prisma.module";
import { HqController } from "./hq.controller";
import { HqService } from "./hq.service";

@Module({
  imports: [PrismaModule],
  controllers: [HqController],
  providers: [HqService],
})
export class HqModule {}
