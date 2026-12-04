import {
  Controller,
  Get,
  Headers,
  Post,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AuthService } from "./auth.service";
import { LoginDto, QuickSwitchPinDto, VerifyPinDto } from "./auth.dto";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { CurrentUser } from "./current-user.decorator";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: { id: string }) {
    return this.auth.me(user.id);
  }

  @Post("verify-pin")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  verifyPin(
    @CurrentUser() user: { tenantId: string },
    @Body() dto: VerifyPinDto,
    @Headers("x-branch-id") branchId?: string,
  ) {
    return this.auth.verifyPin(
      user.tenantId,
      dto,
      branchId?.trim() || undefined,
    );
  }

  @Post("quick-switch")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  quickSwitch(
    @CurrentUser() user: { tenantId: string; id: string },
    @Body() dto: QuickSwitchPinDto,
    @Headers("x-branch-id") branchId?: string,
  ) {
    return this.auth.quickSwitch(
      user.tenantId,
      user.id,
      dto,
      branchId?.trim() || undefined,
    );
  }
}