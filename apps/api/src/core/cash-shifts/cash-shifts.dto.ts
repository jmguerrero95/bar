import { createZodDto } from "nestjs-zod";
import {
  OpenShiftSchema,
  CreateMovementSchema,
  CloseShiftSchema,
} from "@app/shared";

export class OpenShiftDto extends createZodDto(OpenShiftSchema) {}
export class CreateMovementDto extends createZodDto(CreateMovementSchema) {}
export class CloseShiftDto extends createZodDto(CloseShiftSchema) {}