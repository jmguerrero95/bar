import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { PlatformService } from "./platform.service";
import {
  SuperAdminGuard,
  type PlatformAdminRequest,
} from "./super-admin.guard";
import {
  PlatformLoginDto,
  CreateTenantDto,
  UpdateTenantDto,
  ResetOwnerCredentialsDto,
  UpdateTenantDianConfigDto,
  RecordSubscriptionPaymentDto,
} from "./platform.dto";

@Controller("platform")
export class PlatformController {
  constructor(private readonly service: PlatformService) {}

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  login(@Body() dto: PlatformLoginDto) {
    return this.service.login(dto);
  }

  @Get("metrics")
  @UseGuards(SuperAdminGuard)
  getMetrics() {
    return this.service.getPlatformMetrics();
  }

  @Get("tenants")
  @UseGuards(SuperAdminGuard)
  listTenants() {
    return this.service.listTenants();
  }

  @Post("tenants")
  @UseGuards(SuperAdminGuard)
  createTenant(@Body() dto: CreateTenantDto) {
    return this.service.createTenant(dto);
  }

  @Patch("tenants/:id")
  @UseGuards(SuperAdminGuard)
  updateTenant(@Param("id") id: string, @Body() dto: UpdateTenantDto) {
    return this.service.updateTenant(id, dto);
  }

  @Get("tenants/:id/payments")
  @UseGuards(SuperAdminGuard)
  listTenantPayments(@Param("id") id: string) {
    return this.service.listTenantPayments(id);
  }

  @Post("tenants/:id/payments")
  @UseGuards(SuperAdminGuard)
  recordTenantPayment(
    @Param("id") id: string,
    @Req() req: PlatformAdminRequest,
    @Body() dto: RecordSubscriptionPaymentDto,
  ) {
    return this.service.recordTenantPayment(
      id,
      req.platformAdmin?.username ?? "superadmin",
      dto,
    );
  }

  @Post("tenants/:id/reset-owner-credentials")
  @UseGuards(SuperAdminGuard)
  resetOwnerCredentials(
    @Param("id") id: string,
    @Body() dto: ResetOwnerCredentialsDto,
  ) {
    return this.service.resetOwnerCredentials(id, dto);
  }

  @Patch("tenants/:id/dian-config")
  @UseGuards(SuperAdminGuard)
  updateDianConfig(
    @Param("id") id: string,
    @Body() dto: UpdateTenantDianConfigDto,
  ) {
    return this.service.updateDianConfig(id, dto);
  }

  @Post("tenants/:id/dian-test-connection")
  @UseGuards(SuperAdminGuard)
  testDianConnection(
    @Param("id") id: string,
    @Body() dto: UpdateTenantDianConfigDto,
  ) {
    return this.service.testDianConnection(id, dto);
  }
}
