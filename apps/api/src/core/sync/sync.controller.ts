import { Body, Controller, Post, UseGuards } from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { SyncService } from "./sync.service";
import { SyncBatchDto } from "./sync.dto";

@Controller("sync")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
@Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
export class SyncController {
  constructor(private readonly service: SyncService) {}

  @Post("batch")
  processBatch(
    @CurrentUser() user: { tenantId: string; id: string; role: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: SyncBatchDto,
  ) {
    return this.service.processBatch(
      user.tenantId,
      branch.id,
      user.id,
      user.role,
      dto,
    );
  }
}
