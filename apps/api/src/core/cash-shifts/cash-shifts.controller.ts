import { Controller, Get, Post, Body, UseGuards, Param, Query } from "@nestjs/common";
import { CashShiftsService } from "./cash-shifts.service";
import { OpenShiftDto, CreateMovementDto, CloseShiftDto } from "./cash-shifts.dto";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { UserRole } from "@app/shared";

@Controller("shifts")
@UseGuards(JwtAuthGuard, RolesGuard)
export class CashShiftsController {
  constructor(private readonly service: CashShiftsService) {}

  @Get("current")
  current(@CurrentUser() user: { tenantId: string }) {
    return this.service.current(user.tenantId);
  }

  @Post("open")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  open(@CurrentUser() user: { tenantId: string; id: string }, @Body() dto: OpenShiftDto) {
    return this.service.open(user.tenantId, user.id, dto);
  }

  @Post("movements")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  movement(@CurrentUser() user: { tenantId: string; id: string }, @Body() dto: CreateMovementDto) {
    return this.service.movement(user.tenantId, user.id, dto);
  }

  @Post("close")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  close(
    @CurrentUser() user: { tenantId: string; id: string; role: string },
    @Body() dto: CloseShiftDto,
  ) {
    return this.service.close(user.tenantId, user.id, user.role, dto);
  }

  @Get("history")
  @Roles(UserRole.OWNER)
  history(@CurrentUser() user: { tenantId: string }, @Query("limit") limit?: string) {
    return this.service.history(user.tenantId, limit ? parseInt(limit, 10) : 20);
  }
}