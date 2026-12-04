import { Controller, Get, Post, Patch, Param, Body, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { OrdersService } from "./orders.service";
import {
  CreateOrderDto,
  AddOrderItemsDto,
  MoveTableDto,
  MergeOrderDto,
  VoidItemDto,
  ApplyDiscountDto,
  UpdateTipDto,
  SplitOrderDto,
  WaiveVipPenaltyDto,
  ApplyVipPenaltyDto,
  AssignPromoterDto,
} from "./orders.dto";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { BranchGuard } from "../../core/branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../../core/branches/current-branch.decorator";
import { UserRole } from "@app/shared";

@Controller("orders")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  @Get("open")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  open(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.findOpenOrders(user.tenantId, branch.id);
  }

  @Get(":id")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  findOne(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.findOne(user.tenantId, branch.id, id);
  }

  @Post()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateOrderDto,
  ) {
    return this.service.create(user.tenantId, branch.id, user.id, dto);
  }

  @Post(":id/items")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  addItems(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: AddOrderItemsDto,
  ) {
    return this.service.addItems(user.tenantId, branch.id, user.id, id, dto);
  }

  @Post(":id/repeat-last-round")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  repeatLastRound(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.repeatLastRound(user.tenantId, branch.id, user.id, id);
  }

  @Post(":id/move")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  move(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: MoveTableDto,
  ) {
    return this.service.move(user.tenantId, branch.id, id, dto);
  }

  @Post(":id/merge")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  merge(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: MergeOrderDto,
  ) {
    return this.service.merge(user.tenantId, branch.id, id, dto);
  }

  @Post(":id/items/:itemId/void")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  voidItem(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Param("itemId") itemId: string,
    @Body() dto: VoidItemDto,
  ) {
    return this.service.voidItem(user.tenantId, branch.id, user.id, id, itemId, dto);
  }

  @Post(":id/cancel")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  cancel(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.cancel(user.tenantId, branch.id, id);
  }

  @Patch(":id/tip")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  updateTip(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateTipDto,
  ) {
    return this.service.updateTip(user.tenantId, branch.id, id, dto);
  }

  @Post(":id/discount")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  applyDiscount(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: ApplyDiscountDto,
  ) {
    return this.service.applyDiscount(user.tenantId, branch.id, user.id, id, dto);
  }

  @Post(":id/split")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  split(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: SplitOrderDto,
  ) {
    return this.service.split(user.tenantId, branch.id, id, dto);
  }

  @Post(":id/vip-penalty")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  applyVipPenalty(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: ApplyVipPenaltyDto,
  ) {
    return this.service.applyVipPenalty(user.tenantId, branch.id, user.id, id, dto);
  }

  @Post(":id/waive-vip-penalty")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  waiveVipPenalty(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: WaiveVipPenaltyDto,
  ) {
    return this.service.waiveVipPenalty(user.tenantId, branch.id, user.id, id, dto);
  }

  @Patch(":id/promoter")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  assignPromoter(
    @CurrentUser() user: { tenantId: string; id: string; role: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: AssignPromoterDto,
  ) {
    return this.service.assignPromoter(
      user.tenantId,
      branch.id,
      id,
      dto,
      user.id,
      user.role,
    );
  }
}
