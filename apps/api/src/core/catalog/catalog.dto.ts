import { createZodDto } from "nestjs-zod";
import {
  CreateProductSchema,
  UpdateProductSchema,
  AdjustStockSchema,
  CreateCategorySchema,
} from "@app/shared";

export class CreateProductDto extends createZodDto(CreateProductSchema) {}
export class UpdateProductDto extends createZodDto(UpdateProductSchema) {}
export class AdjustStockDto extends createZodDto(AdjustStockSchema) {}
export class CreateCategoryDto extends createZodDto(CreateCategorySchema) {}