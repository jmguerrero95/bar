import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@app/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import { BranchGuard } from "./branch.guard";
import { CurrentBranch, type BranchContext } from "./current-branch.decorator";
import { BranchesService } from "./branches.service";
import {
  CreateBranchDto,
  CreateCashRegisterDto,
  CreateStationDto,
  UpdateBranchDto,
  UpdateCashRegisterDto,
  UpdateStationDto,
} from "./branches.dto";

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class BranchesController {
  constructor(private readonly service: BranchesService) {}

  @Get("branches")
  listAccessible(
    @CurrentUser()
    user: { tenantId: string; id: string; allBranches?: boolean },
  ) {
    return this.service.listAccessible(
      user.tenantId,
      user.id,
      Boolean(user.allBranches),
    );
  }

  @Get("branches/manage")
  @Roles(UserRole.OWNER)
  manage(
    @CurrentUser() user: { tenantId: string; allBranches?: boolean },
  ) {
    return this.service.manage(user.tenantId, Boolean(user.allBranches));
  }

  @Post("branches")
  @Roles(UserRole.OWNER)
  createBranch(
    @CurrentUser()
    user: { tenantId: string; id: string; allBranches?: boolean },
    @Body() dto: CreateBranchDto,
  ) {
    return this.service.createBranch(
      user.tenantId,
      user.id,
      Boolean(user.allBranches),
      dto,
    );
  }

  @Patch("branches/:id")
  @Roles(UserRole.OWNER)
  updateBranch(
    @CurrentUser()
    user: { tenantId: string; id: string; allBranches?: boolean },
    @Param("id") id: string,
    @Body() dto: UpdateBranchDto,
  ) {
    return this.service.updateBranch(
      user.tenantId,
      user.id,
      Boolean(user.allBranches),
      id,
      dto,
    );
  }

  @Get("registers")
  @UseGuards(BranchGuard)
  listRegisters(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.listRegisters(user.tenantId, branch.id);
  }

  @Post("registers")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  createRegister(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateCashRegisterDto,
  ) {
    return this.service.createRegister(user.tenantId, branch.id, user.id, dto);
  }

  @Patch("registers/:id")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  updateRegister(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateCashRegisterDto,
  ) {
    return this.service.updateRegister(
      user.tenantId,
      branch.id,
      user.id,
      id,
      dto,
    );
  }

  @Get("stations")
  @UseGuards(BranchGuard)
  listStations(
    @CurrentUser() user: { tenantId: string },
    @CurrentBranch() branch: BranchContext,
  ) {
    return this.service.listStations(user.tenantId, branch.id);
  }

  @Post("stations")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  createStation(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Body() dto: CreateStationDto,
  ) {
    return this.service.createStation(user.tenantId, branch.id, user.id, dto);
  }

  @Patch("stations/:id")
  @UseGuards(BranchGuard)
  @Roles(UserRole.OWNER)
  updateStation(
    @CurrentUser() user: { tenantId: string; id: string },
    @CurrentBranch() branch: BranchContext,
    @Param("id") id: string,
    @Body() dto: UpdateStationDto,
  ) {
    return this.service.updateStation(
      user.tenantId,
      branch.id,
      user.id,
      id,
      dto,
    );
  }
}
