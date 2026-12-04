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
import { EventsService } from "./events.service";
import {
  ChangeEventStatusDto,
  CheckInTicketDto,
  CreateEventExpenseDto,
  CreateEventTicketTierDto,
  CreateTalentBookingDto,
  CreateVenueEventDto,
  IssueEventTicketDto,
  UpdateEventTicketTierDto,
  UpdateOccupancyDto,
  UpdateTalentBookingDto,
  UpdateVenueEventDto,
} from "./events.dto";

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class EventsController {
  constructor(private readonly service: EventsService) {}

  @Get("events")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  listEvents(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("status") status?: string,
  ) {
    return this.service.listEvents(user.tenantId, branch.id, status);
  }

  @Get("events/active")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  getActiveEvent(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.getActiveEvent(user.tenantId, branch.id);
  }

  @Post("events")
  @Roles(UserRole.OWNER)
  createEvent(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateVenueEventDto,
  ) {
    return this.service.createEvent(user.tenantId, branch.id, user.id, dto);
  }

  @Patch("events/:id")
  @Roles(UserRole.OWNER)
  updateEvent(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateVenueEventDto,
  ) {
    return this.service.updateEvent(user.tenantId, branch.id, user.id, id, dto);
  }

  @Patch("events/:id/status")
  @Roles(UserRole.OWNER)
  changeStatus(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: ChangeEventStatusDto,
  ) {
    return this.service.changeEventStatus(user.tenantId, branch.id, user.id, id, dto);
  }

  @Get("events/:id/pnl")
  @Roles(UserRole.OWNER)
  getEventPnl(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.getEventPnl(user.tenantId, branch.id, id);
  }

  @Post("events/:id/tiers")
  @Roles(UserRole.OWNER)
  createTier(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") eventId: string,
    @Body() dto: CreateEventTicketTierDto,
  ) {
    return this.service.createTicketTier(user.tenantId, branch.id, eventId, dto);
  }

  @Patch("events/:id/tiers/:tierId")
  @Roles(UserRole.OWNER)
  updateTier(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") eventId: string,
    @Param("tierId") tierId: string,
    @Body() dto: UpdateEventTicketTierDto,
  ) {
    return this.service.updateTicketTier(
      user.tenantId,
      branch.id,
      eventId,
      tierId,
      dto,
    );
  }

  @Post("events/:id/tickets")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  issueTickets(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") eventId: string,
    @Body() dto: IssueEventTicketDto,
  ) {
    return this.service.issueEventTickets(
      user.tenantId,
      branch.id,
      user.id,
      eventId,
      dto,
    );
  }

  @Post("events/tickets/checkin")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  checkInTicket(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CheckInTicketDto,
  ) {
    return this.service.checkInTicket(user.tenantId, branch.id, user.id, dto.code);
  }

  @Get("talent")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  listTalent(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("eventId") eventId?: string,
    @Query("status") status?: string,
  ) {
    return this.service.listTalent(user.tenantId, branch.id, { eventId, status });
  }

  @Post("talent")
  @Roles(UserRole.OWNER)
  createTalent(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateTalentBookingDto,
  ) {
    return this.service.createTalent(user.tenantId, branch.id, user.id, dto);
  }

  @Patch("talent/:id")
  @Roles(UserRole.OWNER)
  updateTalent(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateTalentBookingDto,
  ) {
    return this.service.updateTalent(user.tenantId, branch.id, user.id, id, dto);
  }

  @Post("talent/:id/notify-telegram")
  @Roles(UserRole.OWNER)
  notifyTalentTelegram(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.notifyTalentTelegram(user.tenantId, branch.id, id);
  }

  @Get("event-expenses")
  @Roles(UserRole.OWNER)
  listExpenses(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("eventId") eventId?: string,
    @Query("talentBookingId") talentBookingId?: string,
  ) {
    return this.service.listExpenses(user.tenantId, branch.id, {
      eventId,
      talentBookingId,
    });
  }

  @Post("event-expenses")
  @Roles(UserRole.OWNER)
  recordExpense(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateEventExpenseDto,
  ) {
    return this.service.recordExpense(user.tenantId, branch.id, user.id, dto);
  }

  @Get("occupancy")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  getOccupancy(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.getOccupancy(user.tenantId, branch.id);
  }

  @Post("occupancy")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  updateOccupancy(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: UpdateOccupancyDto,
  ) {
    return this.service.updateOccupancy(user.tenantId, branch.id, dto);
  }
}
