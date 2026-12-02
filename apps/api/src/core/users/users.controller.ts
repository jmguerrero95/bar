import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { UserRole } from "@app/shared";
import { UsersService } from "./users.service";
import { CreateUserDto, UpdateUserDto } from "./users.dto";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  findAll(@CurrentUser() user: { tenantId: string }) {
    return this.users.findAll(user.tenantId);
  }

  @Post()
  create(
    @CurrentUser() user: { tenantId: string; id: string },
    @Body() dto: CreateUserDto,
  ) {
    return this.users.create(user.tenantId, user.id, dto);
  }

  @Patch(":id")
  update(
    @CurrentUser() user: { tenantId: string; id: string },
    @Param("id") id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.users.update(user.tenantId, user.id, id, dto);
  }
}
