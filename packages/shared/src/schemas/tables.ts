import { z } from "zod";
import { TableStatusSchema } from "../enums";

export const UpdateTableStatusSchema = z.object({
  status: z.enum(["OCCUPIED", "PAYING"]),
});
export type UpdateTableStatusDto = z.infer<typeof UpdateTableStatusSchema>;

export const CreateTableSchema = z.object({
  name: z.string().min(1),
  number: z.number().int(),
  capacity: z.number().int().default(4),
});
export type CreateTableDto = z.infer<typeof CreateTableSchema>;