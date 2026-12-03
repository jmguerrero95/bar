import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { UserRole } from "@app/shared";
import { AuditService } from "./audit.service";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";

@Controller("audit")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @Roles(UserRole.OWNER)
  findRecent(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("limit") limit?: string,
  ) {
    const parsed = limit ? Number(limit) : 50;
    const safe = Number.isFinite(parsed)
      ? Math.min(Math.max(Math.trunc(parsed), 1), 200)
      : 50;
    return this.audit.findRecent(user.tenantId, branch.id, safe);
  }
}
