import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { BranchGuard } from "../../core/branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../../core/branches/current-branch.decorator";
import { CreateZoneDto, SaveFloorLayoutDto, UpdateZoneDto } from "./tables.dto";
import { ZonesService } from "./zones.service";

@Controller("zones")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class ZonesController {
  constructor(private readonly service: ZonesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  findAll(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("includeInactive") includeInactive?: string,
  ) {
    return this.service.findAll(
      user.tenantId,
      branch.id,
      includeInactive === "true",
    );
  }

  @Post()
  @Roles(UserRole.OWNER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateZoneDto,
  ) {
    return this.service.create(user.tenantId, branch.id, user.id, dto);
  }

  @Patch(":id")
  @Roles(UserRole.OWNER)
  update(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateZoneDto,
  ) {
    return this.service.update(user.tenantId, branch.id, user.id, id, dto);
  }

  @Put(":id/layout")
  @Roles(UserRole.OWNER)
  saveLayout(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: SaveFloorLayoutDto,
  ) {
    return this.service.saveLayout(user.tenantId, branch.id, user.id, id, dto);
  }
}
