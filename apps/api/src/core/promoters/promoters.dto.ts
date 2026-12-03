import { createZodDto } from "nestjs-zod";
import { CreatePromoterSchema, UpdatePromoterSchema } from "@app/shared";

export class CreatePromoterDto extends createZodDto(CreatePromoterSchema) {}
export class UpdatePromoterDto extends createZodDto(UpdatePromoterSchema) {}
