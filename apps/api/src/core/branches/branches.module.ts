import { Global, Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { AuditModule } from "../audit/audit.module";
import { BranchesController } from "./branches.controller";
import { BranchesService } from "./branches.service";
import { BranchGuard } from "./branch.guard";

@Global()
@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [BranchesController],
  providers: [BranchesService, BranchGuard],
  exports: [BranchesService, BranchGuard],
})
export class BranchesModule {}
