import { createZodDto } from "nestjs-zod";
import {
  PlatformLoginSchema,
  CreateTenantSchema,
  UpdateTenantSchema,
  ResetOwnerCredentialsSchema,
} from "@app/shared";

export class PlatformLoginDto extends createZodDto(PlatformLoginSchema) {}
export class CreateTenantDto extends createZodDto(CreateTenantSchema) {}
export class UpdateTenantDto extends createZodDto(UpdateTenantSchema) {}
export class ResetOwnerCredentialsDto extends createZodDto(ResetOwnerCredentialsSchema) {}
