import { createZodDto } from "nestjs-zod";
import { CreateCoverSchema, RedeemCoverSchema } from "@app/shared";

export class CreateCoverDto extends createZodDto(CreateCoverSchema) {}
export class RedeemCoverDto extends createZodDto(RedeemCoverSchema) {}
