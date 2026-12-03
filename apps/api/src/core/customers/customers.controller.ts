import {
  Body,
  Controller,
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
import { CurrentUser } from "../auth/current-user.decorator";
import { CustomersService } from "./customers.service";
import { CreateCustomerDto, UpdateCustomerDto } from "./customers.dto";

@Controller("customers")
@UseGuards(JwtAuthGuard, RolesGuard)
export class CustomersController {
  constructor(private readonly service: CustomersService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.CASHIER, UserRole.WAITER)
  search(
    @CurrentUser() user: { tenantId: string },
    @Query("search") search?: string,
  ) {
    return this.service.search(user.tenantId, search);
  }

  @Post()
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  upsert(
    @CurrentUser() user: { tenantId: string },
    @Body() dto: CreateCustomerDto,
  ) {
    return this.service.upsert(user.tenantId, dto);
  }

  @Patch(":id")
  @Roles(UserRole.OWNER, UserRole.CASHIER)
  update(
    @CurrentUser() user: { tenantId: string },
    @Param("id") id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.service.update(user.tenantId, id, dto);
  }
}
