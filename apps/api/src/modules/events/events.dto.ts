import { createZodDto } from "nestjs-zod";
import {
  ChangeEventStatusSchema,
  CheckInTicketSchema,
  CreateEventExpenseSchema,
  CreateEventTicketTierSchema,
  CreateTalentBookingSchema,
  CreateVenueEventSchema,
  IssueEventTicketSchema,
  UpdateEventTicketTierSchema,
  UpdateOccupancySchema,
  UpdateTalentBookingSchema,
  UpdateVenueEventSchema,
} from "@app/shared";

export class CreateVenueEventDto extends createZodDto(CreateVenueEventSchema) {}
export class UpdateVenueEventDto extends createZodDto(UpdateVenueEventSchema) {}
export class ChangeEventStatusDto extends createZodDto(ChangeEventStatusSchema) {}
export class CreateEventTicketTierDto extends createZodDto(CreateEventTicketTierSchema) {}
export class UpdateEventTicketTierDto extends createZodDto(UpdateEventTicketTierSchema) {}
export class IssueEventTicketDto extends createZodDto(IssueEventTicketSchema) {}
export class CheckInTicketDto extends createZodDto(CheckInTicketSchema) {}
export class CreateTalentBookingDto extends createZodDto(CreateTalentBookingSchema) {}
export class UpdateTalentBookingDto extends createZodDto(UpdateTalentBookingSchema) {}
export class CreateEventExpenseDto extends createZodDto(CreateEventExpenseSchema) {}
export class UpdateOccupancyDto extends createZodDto(UpdateOccupancySchema) {}
