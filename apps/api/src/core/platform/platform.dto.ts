import { createZodDto } from "nestjs-zod";
import {
  PlatformLoginSchema,
  CreateTenantSchema,
  UpdateTenantSchema,
  ResetOwnerCredentialsSchema,
  DianConfigSchema,
  RecordSubscriptionPaymentSchema,
} from "@app/shared";

export class PlatformLoginDto extends createZodDto(PlatformLoginSchema) {}
export class CreateTenantDto extends createZodDto(CreateTenantSchema) {}
export class UpdateTenantDto extends createZodDto(UpdateTenantSchema) {}
export class ResetOwnerCredentialsDto extends createZodDto(ResetOwnerCredentialsSchema) {}
export class UpdateTenantDianConfigDto extends createZodDto(DianConfigSchema) {}
export class RecordSubscriptionPaymentDto extends createZodDto(
  RecordSubscriptionPaymentSchema,
) {}
