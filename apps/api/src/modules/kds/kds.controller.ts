import { Controller, Get, Patch, Param, Body, UseGuards } from "@nestjs/common";
import { KdsService } from "./kds.service";
import { MarkRoundReadyDto } from "./kds.dto";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { UserRole } from "@app/shared";

@Controller("kds")
@UseGuards(JwtAuthGuard, RolesGuard)
export class KdsController {
  constructor(private readonly service: KdsService) {}

  @Get("queue")
  @Roles(UserRole.OWNER, UserRole.BARTENDER)
  queue(@CurrentUser() user: { tenantId: string }) {
    return this.service.queue(user.tenantId);
  }

  @Patch("items/:itemId/ready")
  @Roles(UserRole.OWNER, UserRole.BARTENDER)
  itemReady(
    @CurrentUser() user: { tenantId: string },
    @Param("itemId") itemId: string,
  ) {
    return this.service.markReady(user.tenantId, itemId);
  }

  @Patch("rounds/ready")
  @Roles(UserRole.OWNER, UserRole.BARTENDER)
  roundReady(
    @CurrentUser() user: { tenantId: string },
    @Body() dto: MarkRoundReadyDto,
  ) {
    return this.service.markRoundReady(user.tenantId, dto);
  }
}