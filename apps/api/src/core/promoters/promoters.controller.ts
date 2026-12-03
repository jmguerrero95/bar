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
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { PromotersService } from "./promoters.service";
import { CreatePromoterDto, UpdatePromoterDto } from "./promoters.dto";

@Controller("promoters")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class PromotersController {
  constructor(private readonly service: PromotersService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  list(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("activeOnly") activeOnly?: string,
  ) {
    return this.service.list(
      user.tenantId,
      branch.id,
      activeOnly === "true",
    );
  }

  @Post()
  @Roles(UserRole.OWNER)
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @Body() dto: CreatePromoterDto,
  ) {
    return this.service.create(user.tenantId, user.id, dto);
  }

  @Patch(":id")
  @Roles(UserRole.OWNER)
  update(
    @CurrentUser() user: { tenantId: string; id: string },
    @Param("id") id: string,
    @Body() dto: UpdatePromoterDto,
  ) {
    return this.service.update(user.tenantId, user.id, id, dto);
  }
}
