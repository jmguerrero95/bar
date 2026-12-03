import { createZodDto } from "nestjs-zod";
import {
  CreateBranchSchema,
  UpdateBranchSchema,
  CreateCashRegisterSchema,
  UpdateCashRegisterSchema,
  CreateStationSchema,
  UpdateStationSchema,
} from "@app/shared";

export class CreateBranchDto extends createZodDto(CreateBranchSchema) {}
export class UpdateBranchDto extends createZodDto(UpdateBranchSchema) {}
export class CreateCashRegisterDto extends createZodDto(CreateCashRegisterSchema) {}
export class UpdateCashRegisterDto extends createZodDto(UpdateCashRegisterSchema) {}
export class CreateStationDto extends createZodDto(CreateStationSchema) {}
export class UpdateStationDto extends createZodDto(UpdateStationSchema) {}
