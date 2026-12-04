import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { BranchGuard } from "../../core/branches/branch.guard";
import {
  CurrentBranch,
  type BranchContext,
} from "../../core/branches/current-branch.decorator";
import { ReservationsService } from "./reservations.service";
import {
  CheckInReservationDto,
  CreateReservationDto,
  UpdateReservationDto,
} from "./reservations.dto";

@Controller("reservations")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class ReservationsController {
  constructor(private readonly service: ReservationsService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  list(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("date") date?: string,
    @Query("status") status?: string,
    @Query("eventId") eventId?: string,
  ) {
    return this.service.list(user.tenantId, branch.id, { date, status, eventId });
  }

  @Post()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateReservationDto,
  ) {
    return this.service.create(user.tenantId, branch.id, user.id, dto);
  }

  @Patch(":id")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  update(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateReservationDto,
  ) {
    return this.service.update(user.tenantId, branch.id, user.id, id, dto);
  }

  @Post(":id/check-in")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  checkIn(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: CheckInReservationDto,
  ) {
    return this.service.checkIn(user.tenantId, branch.id, user.id, id, dto);
  }
}
