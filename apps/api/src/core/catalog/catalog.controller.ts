import { Controller, Get, Post, Patch, Param, Body, UseGuards } from "@nestjs/common";
import { CatalogService } from "./catalog.service";
import {
  CreateProductDto,
  UpdateProductDto,
  UpdateBranchProductDto,
  AdjustStockDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from "./catalog.dto";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { UserRole } from "@app/shared";

@Controller("catalog")
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @Get("manage")
  @Roles(UserRole.OWNER)
  manage(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.manage(user.tenantId, branch.id);
  }

  @Get()
  findAll(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.findAll(user.tenantId, branch.id);
  }

  @Post("categories")
  @Roles(UserRole.OWNER)
  createCategory(
    @CurrentUser() user: { tenantId: string },
    @Body() dto: CreateCategoryDto,
  ) {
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
  createProduct(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateProductDto,
  ) {
    return this.service.createProduct(user.tenantId, branch.id, dto);
  }

  @Patch("products/:id")
  @Roles(UserRole.OWNER)
  updateProduct(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.service.updateProduct(user.tenantId, branch.id, user.id, id, dto);
  }

  @Patch("products/:id/branch")
  @Roles(UserRole.OWNER)
  updateBranchProduct(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateBranchProductDto,
  ) {
    return this.service.updateBranchProduct(
      user.tenantId,
      branch.id,
      user.id,
      id,
      dto,
    );
  }

  @Patch("products/:id/stock")
  @Roles(UserRole.OWNER)
  adjustStock(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: AdjustStockDto,
  ) {
    return this.service.adjustStock(user.tenantId, branch.id, id, dto);
  }
}
