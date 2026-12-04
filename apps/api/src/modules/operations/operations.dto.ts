import { createZodDto } from "nestjs-zod";
import {
  CreateBottleKeepSchema,
  CreatePriceRuleSchema,
  CreateStockTransferSchema,
  UpdateBottleKeepSchema,
  UpdatePriceRuleSchema,
  UpdateTipConfigSchema,
} from "@app/shared";

export class CreateStockTransferDto extends createZodDto(CreateStockTransferSchema) {}
export class CreatePriceRuleDto extends createZodDto(CreatePriceRuleSchema) {}
export class UpdatePriceRuleDto extends createZodDto(UpdatePriceRuleSchema) {}
export class UpdateTipConfigDto extends createZodDto(UpdateTipConfigSchema) {}
export class CreateBottleKeepDto extends createZodDto(CreateBottleKeepSchema) {}
export class UpdateBottleKeepDto extends createZodDto(UpdateBottleKeepSchema) {}
