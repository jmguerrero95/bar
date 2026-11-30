import { createZodDto } from "nestjs-zod";
import { LoginSchema, VerifyPinSchema } from "@app/shared";

export class LoginDto extends createZodDto(LoginSchema) {}
export class VerifyPinDto extends createZodDto(VerifyPinSchema) {}