import { Controller, Get, Post, Body, UseGuards, Query } from "@nestjs/common";
import { CashShiftsService } from "./cash-shifts.service";
import { OpenShiftDto, CreateMovementDto, CloseShiftDto } from "./cash-shifts.dto";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { UserRole } from "@app/shared";

@Controller("shifts")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class CashShiftsController {
  constructor(private readonly service: CashShiftsService) {}

  @Get("current")
  current(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("cashRegisterId") cashRegisterId?: string,
  ) {
    return this.service.current(user.tenantId, branch.id, cashRegisterId);
  }

  @Get("active")
  active(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.active(user.tenantId, branch.id);
  }

  @Get("bottle-targets")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  bottleTargets(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.bottleTargets(user.tenantId, branch.id);
  }

  @Post("open")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  open(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: OpenShiftDto,
  ) {
    return this.service.open(user.tenantId, branch.id, user.id, dto);
  }

  @Post("movements")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  movement(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateMovementDto,
  ) {
    return this.service.movement(user.tenantId, branch.id, user.id, dto);
  }

  @Post("close")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  close(
    @CurrentUser() user: { tenantId: string; id: string; role: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CloseShiftDto,
  ) {
    return this.service.close(user.tenantId, branch.id, user.id, user.role, dto);
  }

  @Get("history")
  @Roles(UserRole.OWNER)
  history(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("limit") limit?: string,
  ) {
    const parsed = limit ? parseInt(limit, 10) : 20;
    const safeLimit = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 100) : 20;
    return this.service.history(user.tenantId, branch.id, safeLimit);
  }
}
