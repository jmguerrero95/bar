import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { HqService } from "./hq.service";

@Controller("hq")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER)
export class HqController {
  constructor(private readonly service: HqService) {}

  @Get("overview")
  overview(
    @CurrentUser() user: { tenantId: string; allBranches?: boolean },
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("city") city?: string,
  ) {
    return this.service.overview(
      user.tenantId,
      Boolean(user.allBranches),
      from,
      to,
      city?.trim() || undefined,
    );
  }
}
