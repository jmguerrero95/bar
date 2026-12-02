import { Controller, Get, Post, Patch, Param, Body, UseGuards } from "@nestjs/common";
import { TablesService } from "./tables.service";
import {
  CreateTableDto,
  UpdateTableDto,
  UpdateTableStatusDto,
} from "./tables.dto";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { UserRole } from "@app/shared";

@Controller("tables")
@UseGuards(JwtAuthGuard, RolesGuard)
export class TablesController {
  constructor(private readonly service: TablesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  findAll(@CurrentUser() user: { tenantId: string }) {
    return this.service.findAll(user.tenantId);
  }

  @Get("manage")
  @Roles(UserRole.OWNER)
  manage(@CurrentUser() user: { tenantId: string }) {
    return this.service.manage(user.tenantId);
  }

  @Post()
  @Roles(UserRole.OWNER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @Body() dto: CreateTableDto,
  ) {
    return this.service.create(user.tenantId, user.id, dto);
  }

  @Patch(":id")
  @Roles(UserRole.OWNER)
  update(
    @CurrentUser() user: { tenantId: string; id: string },
    @Param("id") id: string,
    @Body() dto: UpdateTableDto,
  ) {
    return this.service.update(user.tenantId, user.id, id, dto);
  }

  @Patch(":id/status")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  updateStatus(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
    @Body() dto: UpdateTableStatusDto,
  ) {
    return this.service.updateStatus(user.tenantId, id, dto);
  }
}
