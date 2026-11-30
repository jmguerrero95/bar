import { createZodDto } from "nestjs-zod";
import { MarkRoundReadySchema } from "@app/shared";

export class MarkRoundReadyDto extends createZodDto(MarkRoundReadySchema) {}