import { createZodDto } from "nestjs-zod";
import {
  CreateProductSchema,
  UpdateProductSchema,
  UpdateBranchProductSchema,
  AdjustStockSchema,
  CreateCategorySchema,
  UpdateCategorySchema,
} from "@app/shared";

export class CreateProductDto extends createZodDto(CreateProductSchema) {}
export class UpdateProductDto extends createZodDto(UpdateProductSchema) {}
export class UpdateBranchProductDto extends createZodDto(UpdateBranchProductSchema) {}
export class AdjustStockDto extends createZodDto(AdjustStockSchema) {}
export class CreateCategoryDto extends createZodDto(CreateCategorySchema) {}
export class UpdateCategoryDto extends createZodDto(UpdateCategorySchema) {}
