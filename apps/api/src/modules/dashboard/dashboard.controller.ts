import { Controller, Get, UseGuards } from "@nestjs/common";
import { DashboardService } from "./dashboard.service";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { UserRole } from "@app/shared";

@Controller("dashboard")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER)
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  @Get("summary")
  summary(@CurrentUser() user: { tenantId: string }) {
    return this.service.summary(user.tenantId);
  }

  @Get("voids")
  voids(@CurrentUser() user: { tenantId: string }) {
    return this.service.voids(user.tenantId);
  }

  @Get("low-stock")
  lowStock(@CurrentUser() user: { tenantId: string }) {
    return this.service.lowStock(user.tenantId);
  }
}