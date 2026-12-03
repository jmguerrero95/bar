import { createZodDto } from "nestjs-zod";
import { CreatePrinterSchema, UpdatePrinterSchema } from "@app/shared";

export class CreatePrinterDto extends createZodDto(CreatePrinterSchema) {}
export class UpdatePrinterDto extends createZodDto(UpdatePrinterSchema) {}
