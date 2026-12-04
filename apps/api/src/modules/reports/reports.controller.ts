import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../../core/auth/jwt-auth.guard";
import { RolesGuard } from "../../core/auth/roles.guard";
import { Roles } from "../../core/auth/roles.decorator";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { ReportsService } from "./reports.service";

interface HeaderReq {
  headers: Record<string, string | string[] | undefined>;
}

interface DownloadReply {
  header(name: string, value: string): unknown;
  send(payload: Buffer): unknown;
}

interface ReportUser {
  id: string;
  tenantId: string;
  allBranches?: boolean;
}

@Controller("reports")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER)
export class ReportsController {
  constructor(private readonly service: ReportsService) {}

  private headerBranch(req: HeaderReq): string | undefined {
    const raw = req.headers["x-branch-id"];
    return Array.isArray(raw) ? raw[0] : raw;
  }

  @Get("overview")
  overview(
    @CurrentUser() user: ReportUser,
    @Req() req: HeaderReq,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("branchId") branchId?: string,
    @Query("cashRegisterId") cashRegisterId?: string,
  ) {
    return this.service.overview({
      tenantId: user.tenantId,
      userId: user.id,
      allBranches: Boolean(user.allBranches),
      requestedBranchId: branchId,
      headerBranchId: this.headerBranch(req),
      from,
      to,
      cashRegisterId: cashRegisterId?.trim() || undefined,
    });
  }

  @Get("staff")
  staff(
    @CurrentUser() user: ReportUser,
    @Req() req: HeaderReq,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("branchId") branchId?: string,
    @Query("cashRegisterId") cashRegisterId?: string,
  ) {
    return this.service.staff({
      tenantId: user.tenantId,
      userId: user.id,
      allBranches: Boolean(user.allBranches),
      requestedBranchId: branchId,
      headerBranchId: this.headerBranch(req),
      from,
      to,
      cashRegisterId: cashRegisterId?.trim() || undefined,
    });
  }

  @Get("promoters")
  promoters(
    @CurrentUser() user: ReportUser,
    @Req() req: HeaderReq,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("branchId") branchId?: string,
    @Query("cashRegisterId") cashRegisterId?: string,
  ) {
    return this.service.promoters({
      tenantId: user.tenantId,
      userId: user.id,
      allBranches: Boolean(user.allBranches),
      requestedBranchId: branchId,
      headerBranchId: this.headerBranch(req),
      from,
      to,
      cashRegisterId: cashRegisterId?.trim() || undefined,
    });
  }

  @Get("export")
  async export(
    @CurrentUser() user: ReportUser,
    @Req() req: HeaderReq,
    @Res() reply: DownloadReply,
    @Query("format") format = "xlsx",
    @Query("dataset") dataset = "sales",
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("branchId") branchId?: string,
    @Query("cashRegisterId") cashRegisterId?: string,
  ) {
    if (format !== "xlsx" && format !== "csv") {
      throw new BadRequestException("Formato inválido (usa xlsx o csv)");
    }
    if (
      dataset !== "sales" &&
      dataset !== "shifts" &&
      dataset !== "staff" &&
      dataset !== "voids" &&
      dataset !== "promoters"
    ) {
      throw new BadRequestException("Dataset inválido");
    }

    const file = await this.service.exportReport(format, dataset, {
      tenantId: user.tenantId,
      userId: user.id,
      allBranches: Boolean(user.allBranches),
      requestedBranchId: branchId,
      headerBranchId: this.headerBranch(req),
      from,
      to,
      cashRegisterId: cashRegisterId?.trim() || undefined,
    });

    reply.header("Content-Type", file.contentType);
    reply.header(
      "Content-Disposition",
      `attachment; filename="${file.filename}"`,
    );
    return reply.send(file.buffer);
  }
}
