import { createZodDto } from "nestjs-zod";
import { SyncBatchSchema } from "@app/shared";

export class SyncBatchDto extends createZodDto(SyncBatchSchema) {}
