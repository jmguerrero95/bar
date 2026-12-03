import { Controller, Get, Post, Patch, Param, Body, UseGuards, Query } from "@nestjs/common";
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
} from "./orders.dto";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { UserRole } from "@app/shared";

@Controller("orders")
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  @Get("open")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  open(@CurrentUser() user: { tenantId: string }) {
    return this.service.findOpenOrders(user.tenantId);
  }

  @Get(":id")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  findOne(@CurrentUser() user: { tenantId: string }, @Param("id") id: string) {
    return this.service.findOne(user.tenantId, id);
  }

  @Post()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  create(@CurrentUser() user: { tenantId: string; id: string }, @Body() dto: CreateOrderDto) {
    return this.service.create(user.tenantId, user.id, dto);
  }

  @Post(":id/items")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  addItems(
    @CurrentUser() user: { tenantId: string; id: string },
    @Param("id") id: string,
    @Body() dto: AddOrderItemsDto,
  ) {
    return this.service.addItems(user.tenantId, user.id, id, dto);
  }

  @Post(":id/move")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  move(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
    @Body() dto: MoveTableDto,
  ) {
    return this.service.move(user.tenantId, id, dto);
  }

  @Post(":id/merge")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  merge(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
    @Body() dto: MergeOrderDto,
  ) {
    return this.service.merge(user.tenantId, id, dto);
  }

  @Post(":id/items/:itemId/void")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  voidItem(
    @CurrentUser() user: { tenantId: string; id: string },
    @Param("id") id: string,
    @Param("itemId") itemId: string,
    @Body() dto: VoidItemDto,
  ) {
    return this.service.voidItem(user.tenantId, user.id, id, itemId, dto);
  }

  @Post(":id/cancel")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  cancel(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
  ) {
    return this.service.cancel(user.tenantId, id);
  }

  @Patch(":id/tip")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  updateTip(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
    @Body() dto: UpdateTipDto,
  ) {
    return this.service.updateTip(user.tenantId, id, dto);
  }

  @Post(":id/discount")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  applyDiscount(
    @CurrentUser() user: { tenantId: string; id: string },
    @Param("id") id: string,
    @Body() dto: ApplyDiscountDto,
  ) {
    return this.service.applyDiscount(user.tenantId, user.id, id, dto);
  }

  @Post(":id/split")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  split(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
    @Body() dto: SplitOrderDto,
  ) {
    return this.service.split(user.tenantId, id, dto);
  }
}