import { createZodDto } from "nestjs-zod";
import { UpdateTableStatusSchema } from "@app/shared";

export class UpdateTableStatusDto extends createZodDto(UpdateTableStatusSchema) {}