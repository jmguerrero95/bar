import { Controller, Get, Param } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { PublicMenuService } from "./public-menu.service";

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
}
