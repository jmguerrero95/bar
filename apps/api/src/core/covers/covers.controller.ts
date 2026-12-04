import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { FeatureGuard } from "../auth/feature.guard";
import { RequireFeature } from "../auth/require-feature.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { CoversService } from "./covers.service";
import { CreateCoverDto, RedeemCoverDto } from "./covers.dto";

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard, BranchGuard)
@RequireFeature("nightclub")
export class CoversController {
  constructor(private readonly service: CoversService) {}

  @Post("covers")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateCoverDto,
  ) {
    return this.service.createBatch(user.tenantId, branch.id, user.id, dto);
  }

  @Get("covers/recent")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  recent(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("limit") limit?: string,
  ) {
    return this.service.listRecent(
      user.tenantId,
      branch.id,
      limit ? parseInt(limit, 10) : 15,
    );
  }

  @Post("covers/:id/reprint")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  reprint(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.reprint(user.tenantId, branch.id, id);
  }

  @Get("covers/validate/:code")
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  validate(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("code") code: string,
  ) {
    return this.service.validateCode(user.tenantId, branch.id, code);
  }

  @Post("orders/:id/redeem-cover")
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  redeemOnOrder(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") orderId: string,
    @Body() dto: RedeemCoverDto,
  ) {
    return this.service.redeemOnOrder(
      user.tenantId,
      branch.id,
      user.id,
      orderId,
      dto,
    );
  }
}
