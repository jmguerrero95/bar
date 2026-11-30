import { createZodDto } from "nestjs-zod";
import {
  CreateOrderSchema,
  AddOrderItemsSchema,
  MoveTableSchema,
  MergeOrderSchema,
  VoidItemSchema,
} from "@app/shared";

export class CreateOrderDto extends createZodDto(CreateOrderSchema) {}
export class AddOrderItemsDto extends createZodDto(AddOrderItemsSchema) {}
export class MoveTableDto extends createZodDto(MoveTableSchema) {}
export class MergeOrderDto extends createZodDto(MergeOrderSchema) {}
export class VoidItemDto extends createZodDto(VoidItemSchema) {}