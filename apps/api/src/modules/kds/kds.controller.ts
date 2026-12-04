import { Controller, Get, Patch, Param, Body, Query, UseGuards } from "@nestjs/common";
import { KdsService } from "./kds.service";
import { MarkRoundReadyDto } from "./kds.dto";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { FeatureGuard } from "../../core/auth/feature.guard";
import { RequireFeature } from "../../core/auth/require-feature.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { BranchGuard } from "../../core/branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../../core/branches/current-branch.decorator";
import { UserRole } from "@app/shared";

@Controller("kds")
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard, BranchGuard)
@RequireFeature("kds")
export class KdsController {
  constructor(private readonly service: KdsService) {}

  @Get("queue")
  @Roles(UserRole.OWNER, UserRole.BARTENDER)
  queue(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("stationId") stationId?: string,
  ) {
    return this.service.queue(user.tenantId, branch.id, stationId?.trim() || undefined);
  }

  @Patch("items/:itemId/ready")
  @Roles(UserRole.OWNER, UserRole.BARTENDER)
  itemReady(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("itemId") itemId: string,
  ) {
    return this.service.markReady(user.tenantId, branch.id, itemId);
  }

  @Patch("rounds/ready")
  @Roles(UserRole.OWNER, UserRole.BARTENDER)
  roundReady(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: MarkRoundReadyDto,
    @Query("stationId") stationId?: string,
  ) {
    return this.service.markRoundReady(
      user.tenantId,
      branch.id,
      dto,
      stationId?.trim() || undefined,
    );
  }
}
