import { createZodDto } from "nestjs-zod";
import { DianCreditNoteSchema } from "@app/shared";

export class DianCreditNoteDto extends createZodDto(DianCreditNoteSchema) {}
