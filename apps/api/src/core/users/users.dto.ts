import { createZodDto } from "nestjs-zod";
import { CreateUserSchema, UpdateUserSchema } from "@app/shared";

export class CreateUserDto extends createZodDto(CreateUserSchema) {}
export class UpdateUserDto extends createZodDto(UpdateUserSchema) {}
