import { Controller, ForbiddenException, Get, Post, Patch, Param, Body, UseGuards } from "@nestjs/common";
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
    @CurrentUser() user: { tenantId: string; allBranches?: boolean },
    @Body() dto: CreateCategoryDto,
  ) {
    if (!user.allBranches) {
      throw new ForbiddenException("Solo el administrador global puede crear categorías");
    }
    return this.service.createCategory(user.tenantId, dto);
  }

  @Patch("categories/:id")
  @Roles(UserRole.OWNER)
  updateCategory(
    @CurrentUser() user: { tenantId: string; allBranches?: boolean },
    @Param("id") id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    if (!user.allBranches) {
      throw new ForbiddenException("Solo el administrador global puede editar categorías");
    }
    return this.service.updateCategory(user.tenantId, id, dto);
  }

  @Post("products")
  @Roles(UserRole.OWNER)
  createProduct(
    @CurrentUser() user: { tenantId: string; allBranches?: boolean },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateProductDto,
  ) {
    if (!user.allBranches) {
      throw new ForbiddenException("Solo el administrador global puede crear productos maestros");
    }
    return this.service.createProduct(user.tenantId, branch.id, dto);
  }

  @Patch("products/:id")
  @Roles(UserRole.OWNER)
  updateProduct(
    @CurrentUser() user: { tenantId: string; id: string; allBranches?: boolean },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateProductDto,
  ) {
    if (!user.allBranches) {
      throw new ForbiddenException(
        "Solo el administrador global puede editar el catálogo maestro; usa el ajuste local por sede",
      );
    }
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
