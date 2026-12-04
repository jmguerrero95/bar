import { createZodDto } from "nestjs-zod";
import {
  CreateTableSchema,
  UpdateTableSchema,
  UpdateTableStatusSchema,
  JoinTablesGroupSchema,
  DetachTableFromGroupSchema,
  CreateZoneSchema,
  UpdateZoneSchema,
  SaveFloorLayoutSchema,
} from "@app/shared";

export class UpdateTableStatusDto extends createZodDto(UpdateTableStatusSchema) {}
export class CreateTableDto extends createZodDto(CreateTableSchema) {}
export class UpdateTableDto extends createZodDto(UpdateTableSchema) {}
export class JoinTablesGroupDto extends createZodDto(JoinTablesGroupSchema) {}
export class DetachTableFromGroupDto extends createZodDto(DetachTableFromGroupSchema) {}
export class CreateZoneDto extends createZodDto(CreateZoneSchema) {}
export class UpdateZoneDto extends createZodDto(UpdateZoneSchema) {}
export class SaveFloorLayoutDto extends createZodDto(SaveFloorLayoutSchema) {}
