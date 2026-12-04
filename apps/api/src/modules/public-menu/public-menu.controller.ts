import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  CreatePublicTableCallDto,
  PublicMenuService,
} from "./public-menu.service";

@Controller("public/menu")
export class PublicMenuController {
  constructor(private readonly service: PublicMenuService) {}

  @Get(":tenantSlug/:branchCode")
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  getMenu(
    @Param("tenantSlug") tenantSlug: string,
    @Param("branchCode") branchCode: string,
  ) {
    return this.service.getMenu(tenantSlug, branchCode);
  }

  @Post(":tenantSlug/:branchCode/call")
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  callStaff(
    @Param("tenantSlug") tenantSlug: string,
    @Param("branchCode") branchCode: string,
    @Body() dto: CreatePublicTableCallDto,
  ) {
    return this.service.createTableCall(tenantSlug, branchCode, dto);
  }
}
