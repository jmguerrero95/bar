import { createZodDto } from "nestjs-zod";
import { CreatePurchaseSchema } from "@app/shared";

export class CreatePurchaseDto extends createZodDto(CreatePurchaseSchema) {}
