import { createZodDto } from "nestjs-zod";
import { CreatePaymentsSchema } from "@app/shared";

export class CreatePaymentsDto extends createZodDto(CreatePaymentsSchema) {}