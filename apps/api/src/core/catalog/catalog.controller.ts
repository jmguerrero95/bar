import { Controller, Get, Post, Patch, Param, Body, UseGuards } from "@nestjs/common";
import { CatalogService } from "./catalog.service";
import { CreateProductDto, UpdateProductDto, AdjustStockDto, CreateCategoryDto, UpdateCategoryDto } from "./catalog.dto";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { UserRole } from "@app/shared";

@Controller("catalog")
@UseGuards(JwtAuthGuard, RolesGuard)
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @Get("manage")
  @Roles(UserRole.OWNER)
  manage(@CurrentUser() user: { tenantId: string }) {
    return this.service.manage(user.tenantId);
  }

  @Get()
  findAll(@CurrentUser() user: { tenantId: string }) {
    return this.service.findAll(user.tenantId);
  }

  @Post("categories")
  @Roles(UserRole.OWNER)
  createCategory(@CurrentUser() user: { tenantId: string }, @Body() dto: CreateCategoryDto) {
    return this.service.createCategory(user.tenantId, dto);
  }

  @Patch("categories/:id")
  @Roles(UserRole.OWNER)
  updateCategory(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.service.updateCategory(user.tenantId, id, dto);
  }

  @Post("products")
  @Roles(UserRole.OWNER)
  createProduct(@CurrentUser() user: { tenantId: string }, @Body() dto: CreateProductDto) {
    return this.service.createProduct(user.tenantId, dto);
  }

  @Patch("products/:id")
  @Roles(UserRole.OWNER)
  updateProduct(
    @CurrentUser() user: { tenantId: string; id: string },
    @Param("id") id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.service.updateProduct(user.tenantId, user.id, id, dto);
  }

  @Patch("products/:id/stock")
  @Roles(UserRole.OWNER)
  adjustStock(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
    @Body() dto: AdjustStockDto,
  ) {
    return this.service.adjustStock(user.tenantId, id, dto);
  }
}