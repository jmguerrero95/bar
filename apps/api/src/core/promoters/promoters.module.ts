import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { AuditModule } from "../audit/audit.module";
import { PromotersService } from "./promoters.service";
import { PromotersController } from "./promoters.controller";

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [PromotersController],
  providers: [PromotersService],
  exports: [PromotersService],
})
export class PromotersModule {}
