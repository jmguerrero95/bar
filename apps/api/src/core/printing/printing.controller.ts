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
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { FeatureGuard } from "../auth/feature.guard";
import { RequireFeature } from "../auth/require-feature.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "../branches/branch.guard";
import { CurrentBranch, type BranchContext } from "../branches/current-branch.decorator";
import { PrintingService } from "./printing.service";
import { CreatePrinterDto, UpdatePrinterDto } from "./printing.dto";

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
export class PrintingController {
  constructor(private readonly service: PrintingService) {}

  @Get("printers")
  @UseGuards(BranchGuard)
  listPrinters(
    @CurrentUser() user: { tenantId: string; role: string },
    @CurrentBranch() branch: BranchContext,
    @Query("limit") limit?: string,
  ) {
    return this.service.listPrinters(
      user.tenantId,
      branch.id,
      limit ? Number(limit) : 10,
      { isOwner: user.role === "OWNER" },
    );
  }

  @Get("printers/jobs")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  @RequireFeature("printers")
  listPrintJobs(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Query("limit") limit?: string,
  ) {
    return this.service.listPrintJobs(
      user.tenantId,
      branch.id,
      limit ? Number(limit) : 30,
    );
  }

  @Post("printers")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  @RequireFeature("printers")
  createPrinter(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreatePrinterDto,
  ) {
    return this.service.createPrinter(user.tenantId, branch.id, user.id, dto);
  }

  @Patch("printers/:id")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  @RequireFeature("printers")
  updatePrinter(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdatePrinterDto,
  ) {
    return this.service.updatePrinter(user.tenantId, branch.id, user.id, id, dto);
  }

  @Delete("printers/:id")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  @RequireFeature("printers")
  deletePrinter(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.deletePrinter(user.tenantId, branch.id, user.id, id);
  }

  @Post("branches/:id/print-agent-token")
  @Roles(UserRole.OWNER)
  @RequireFeature("printers")
  generateToken(
    @CurrentUser() user: { tenantId: string; id: string; allBranches?: boolean },
    @Param("id") branchId: string,
  ) {
    return this.service.generateAgentToken(
      user.tenantId,
      branchId,
      user.id,
      Boolean(user.allBranches),
    );
  }

  @Post("printers/:id/test")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  @RequireFeature("printers")
  testPrinter(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
  ) {
    return this.service.testPrinter(user.tenantId, branch.id, id);
  }

  @Post("printing/precheck/:orderId")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  @RequireFeature("printers")
  printPrecheck(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("orderId") orderId: string,
  ) {
    return this.service.printOrderTicket(
      user.tenantId,
      branch.id,
      orderId,
      "PRECHECK",
    );
  }

  @Post("printing/receipt/:orderId")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  @RequireFeature("printers")
  printReceipt(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("orderId") orderId: string,
  ) {
    return this.service.printOrderTicket(
      user.tenantId,
      branch.id,
      orderId,
      "RECEIPT",
    );
  }

  @Post("printing/z-report/:shiftId")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  @RequireFeature("printers")
  printZReport(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
    @Param("shiftId") shiftId: string,
  ) {
    return this.service.printZReport(user.tenantId, branch.id, shiftId);
  }
}
