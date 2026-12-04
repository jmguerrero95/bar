import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { FeatureGuard } from "../auth/feature.guard";
import { RequireFeature } from "../auth/require-feature.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { PurchasesService } from "./purchases.service";
import { CreatePurchaseDto } from "./purchases.dto";

@Controller("purchases")
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard, BranchGuard)
@RequireFeature("inventory")
export class PurchasesController {
  constructor(private readonly service: PurchasesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  list(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.service.list(user.tenantId, branch.id, from, to);
  }

  @Post()
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreatePurchaseDto,
  ) {
    return this.service.create(user.tenantId, branch.id, user.id, dto);
  }
}
