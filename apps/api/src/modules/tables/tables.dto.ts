import { createZodDto } from "nestjs-zod";
import {
  CreateTableSchema,
  UpdateTableSchema,
  UpdateTableStatusSchema,
} from "@app/shared";

export class UpdateTableStatusDto extends createZodDto(UpdateTableStatusSchema) {}
export class CreateTableDto extends createZodDto(CreateTableSchema) {}
export class UpdateTableDto extends createZodDto(UpdateTableSchema) {}
