import { Controller, Post, Param, Body, UseGuards } from "@nestjs/common";
import { PaymentsService } from "./payments.service";
import { CreatePaymentsDto } from "./payments.dto";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { UserRole } from "@app/shared";

@Controller("orders")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class PaymentsController {
  constructor(private readonly service: PaymentsService) {}

  @Post(":id/payments")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: CreatePaymentsDto,
  ) {
    return this.service.create(user.tenantId, branch.id, user.id, id, dto);
  }
}
