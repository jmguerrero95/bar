import {
  Body,
  Controller,
  Get,
  Param,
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
import { DianService } from "./dian.service";
import { DianCreditNoteDto } from "./dian.dto";

@Controller("dian")
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard, BranchGuard)
@RequireFeature("dian")
export class DianController {
  constructor(private readonly service: DianService) {}

  @Get("status")
  getStatus(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.getStatus(user.tenantId, branch.id);
  }

  @Get("orders")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  listOrders(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("status") status?: string,
  ) {
    return this.service.listOrders(user.tenantId, branch.id, status);
  }

  @Post("orders/:id/retry")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  retryOrder(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.retryOrder(user.tenantId, branch.id, id);
  }

  @Post("orders/:id/credit-note")
  @Roles(UserRole.OWNER)
  issueCreditNote(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: DianCreditNoteDto,
  ) {
    return this.service.issueCreditNote(user.tenantId, branch.id, user.id, id, dto.reason);
  }
}
