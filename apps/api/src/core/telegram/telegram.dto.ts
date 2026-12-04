import { createZodDto } from "nestjs-zod";
import {
  UpdateTelegramConfigSchema,
  TestTelegramMessageSchema,
} from "@app/shared";

export class UpdateTelegramConfigDto extends createZodDto(
  UpdateTelegramConfigSchema,
) {}

export class TestTelegramMessageDto extends createZodDto(
  TestTelegramMessageSchema,
) {}
