import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { BranchGuard } from "../../core/branches/branch.guard";
import {
  CurrentBranch,
  type BranchContext,
} from "../../core/branches/current-branch.decorator";
import { BarInventoryService } from "./bar-inventory.service";
import { PriceRulesService } from "./price-rules.service";
import { BottleKeepService } from "./bottle-keep.service";
import { TableCallsService } from "./table-calls.service";
import { TipsService } from "./tips.service";
import {
  CreateBottleKeepDto,
  CreatePriceRuleDto,
  CreateStockTransferDto,
  UpdateBottleKeepDto,
  UpdatePriceRuleDto,
  UpdateTipConfigDto,
} from "./operations.dto";

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, BranchGuard)
export class OperationsController {
  constructor(
    private readonly barInventory: BarInventoryService,
    private readonly priceRules: PriceRulesService,
    private readonly bottleKeep: BottleKeepService,
    private readonly tableCalls: TableCallsService,
    private readonly tips: TipsService,
  ) {}

  @Get("bar-inventory")
  @Roles(UserRole.OWNER, UserRole.BARTENDER, UserRole.CASHIER)
  getBarStocks(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.barInventory.getBarStocks(user.tenantId, branch.id);
  }

  @Post("bar-inventory/transfers")
  @Roles(UserRole.OWNER, UserRole.BARTENDER, UserRole.CASHIER)
  transferStock(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateStockTransferDto,
  ) {
    return this.barInventory.transferStock(user.tenantId, branch.id, user.id, dto);
  }

  @Get("price-rules")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  listPriceRules(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.priceRules.list(user.tenantId, branch.id);
  }

  @Post("price-rules")
  @Roles(UserRole.OWNER)
  createPriceRule(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreatePriceRuleDto,
  ) {
    return this.priceRules.create(user.tenantId, branch.id, user.id, dto);
  }

  @Patch("price-rules/:id")
  @Roles(UserRole.OWNER)
  updatePriceRule(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdatePriceRuleDto,
  ) {
    return this.priceRules.update(user.tenantId, branch.id, user.id, id, dto);
  }

  @Delete("price-rules/:id")
  @Roles(UserRole.OWNER)
  deletePriceRule(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.priceRules.remove(user.tenantId, branch.id, id);
  }

  @Get("bottle-keeps")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER, UserRole.BARTENDER)
  listBottleKeeps(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    return this.bottleKeep.list(user.tenantId, branch.id, { status, search });
  }

  @Post("bottle-keeps")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER, UserRole.BARTENDER)
  createBottleKeep(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateBottleKeepDto,
  ) {
    return this.bottleKeep.create(user.tenantId, branch.id, user.id, dto);
  }

  @Post("bottle-keeps/:id/retrieve")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER, UserRole.BARTENDER)
  retrieveBottleKeep(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.bottleKeep.retrieve(user.tenantId, branch.id, user.id, id);
  }

  @Patch("bottle-keeps/:id")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  updateBottleKeep(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateBottleKeepDto,
  ) {
    return this.bottleKeep.update(user.tenantId, branch.id, user.id, id, dto);
  }

  @Get("table-calls")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  listTableCalls(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.tableCalls.listActive(user.tenantId, branch.id);
  }

  @Patch("table-calls/:id/resolve")
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  resolveTableCall(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.tableCalls.resolve(user.tenantId, branch.id, user.id, id);
  }

  @Get("tips/config")
  @Roles(UserRole.OWNER)
  getTipsConfig(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.tips.getConfig(user.tenantId, branch.id);
  }

  @Patch("tips/config")
  @Roles(UserRole.OWNER)
  updateTipsConfig(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: UpdateTipConfigDto,
  ) {
    return this.tips.updateConfig(user.tenantId, branch.id, user.id, dto);
  }

  @Get("tips/settlement")
  @Roles(UserRole.OWNER)
  getTipsSettlement(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.tips.getSettlement(user.tenantId, branch.id, from, to);
  }
}
