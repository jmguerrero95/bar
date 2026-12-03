import { createZodDto } from "nestjs-zod";
import { DianConfigSchema, DianCreditNoteSchema } from "@app/shared";

export class DianConfigDto extends createZodDto(DianConfigSchema) {}
export class DianCreditNoteDto extends createZodDto(DianCreditNoteSchema) {}
