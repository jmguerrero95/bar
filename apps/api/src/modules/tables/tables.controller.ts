import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from "@nestjs/common";
import { TablesService } from "./tables.service";
import {
  CreateTableDto,
  UpdateTableDto,
  UpdateTableStatusDto,
  JoinTablesGroupDto,
  DetachTableFromGroupDto,
} from "./tables.dto";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { BranchGuard } from "../../core/branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../../core/branches/current-branch.decorator";
import { UserRole } from "@app/shared";

@Controller("tables")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class TablesController {
  constructor(private readonly service: TablesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  findAll(
    @CurrentUser() user: { id: string; tenantId: string; role: string; allZones?: boolean },
    @CurrentBranch() branch: BranchContext,
    @Query("includeAll") includeAll?: string,
  ) {
    return this.service.findAll(
      user.tenantId,
      branch.id,
      user,
      includeAll === "true",
    );
  }

  @Post("groups")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  joinGroup(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: JoinTablesGroupDto,
  ) {
    return this.service.joinGroup(user.tenantId, branch.id, user.id, dto);
  }

  @Post("groups/:groupId/detach")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  detachFromGroup(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("groupId") groupId: string,
    @Body() dto: DetachTableFromGroupDto,
  ) {
    return this.service.detachFromGroup(user.tenantId, branch.id, user.id, groupId, dto);
  }

  @Get("manage")
  @Roles(UserRole.OWNER)
  manage(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.manage(user.tenantId, branch.id);
  }

  @Post()
  @Roles(UserRole.OWNER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateTableDto,
  ) {
    return this.service.create(user.tenantId, branch.id, user.id, dto);
  }

  @Patch(":id")
  @Roles(UserRole.OWNER)
  update(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateTableDto,
  ) {
    return this.service.update(user.tenantId, branch.id, user.id, id, dto);
  }

  @Patch(":id/status")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  updateStatus(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateTableStatusDto,
  ) {
    return this.service.updateStatus(user.tenantId, branch.id, id, dto);
  }
}
