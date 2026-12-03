import { createZodDto } from "nestjs-zod";
import { CreateCustomerSchema, UpdateCustomerSchema } from "@app/shared";

export class CreateCustomerDto extends createZodDto(CreateCustomerSchema) {}
export class UpdateCustomerDto extends createZodDto(UpdateCustomerSchema) {}
