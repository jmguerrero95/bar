import { createZodDto } from "nestjs-zod";
import {
  CheckInReservationSchema,
  CreateReservationSchema,
  UpdateReservationSchema,
} from "@app/shared";

export class CreateReservationDto extends createZodDto(CreateReservationSchema) {}
export class UpdateReservationDto extends createZodDto(UpdateReservationSchema) {}
export class CheckInReservationDto extends createZodDto(CheckInReservationSchema) {}
