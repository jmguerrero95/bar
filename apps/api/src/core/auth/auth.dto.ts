import { createZodDto } from "nestjs-zod";
import { LoginSchema, QuickSwitchPinSchema, VerifyPinSchema } from "@app/shared";

export class LoginDto extends createZodDto(LoginSchema) {}
export class VerifyPinDto extends createZodDto(VerifyPinSchema) {}
export class QuickSwitchPinDto extends createZodDto(QuickSwitchPinSchema) {}