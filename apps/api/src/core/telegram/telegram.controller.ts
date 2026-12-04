import { Body, Controller, Get, Patch, Post, UseGuards } from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { TelegramService } from "./telegram.service";
import {
  TestTelegramMessageDto,
  UpdateTelegramConfigDto,
} from "./telegram.dto";

@Controller("telegram")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
@Roles(UserRole.OWNER)
export class TelegramController {
  constructor(private readonly service: TelegramService) {}

  @Get("config")
  getConfig(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.getConfig(user.tenantId, branch.id);
  }

  @Patch("config")
  updateConfig(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: UpdateTelegramConfigDto,
  ) {
    return this.service.updateConfig(user.tenantId, branch.id, user.id, dto);
  }

  @Post("test")
  testConnection(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: TestTelegramMessageDto,
  ) {
    return this.service.sendTest(user.tenantId, branch.id, dto);
  }
}
