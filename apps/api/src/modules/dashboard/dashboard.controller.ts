import { Controller, Get, UseGuards } from "@nestjs/common";
import { DashboardService } from "./dashboard.service";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { BranchGuard } from "../../core/branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../../core/branches/current-branch.decorator";
import { UserRole } from "@app/shared";

@Controller("dashboard")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
@Roles(UserRole.OWNER)
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  @Get("summary")
  summary(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.summary(user.tenantId, branch.id);
  }

  @Get("voids")
  voids(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.voids(user.tenantId, branch.id);
  }

  @Get("low-stock")
  lowStock(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.lowStock(user.tenantId, branch.id);
  }
}
