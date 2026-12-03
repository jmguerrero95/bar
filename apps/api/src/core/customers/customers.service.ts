import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateCustomerDto, UpdateCustomerDto } from "./customers.dto";

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async search(tenantId: string, q?: string) {
    const clean = q?.trim();
    return this.prisma.customer.findMany({
      where: {
        tenantId,
        ...(clean
          ? {
              OR: [
                { docNumber: { contains: clean, mode: "insensitive" } },
                { name: { contains: clean, mode: "insensitive" } },
                { email: { contains: clean, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: 15,
    });
  }

  async upsert(tenantId: string, dto: CreateCustomerDto) {
    const docType = dto.docType ?? "CC";
    const docNumber = dto.docNumber.trim();
    return this.prisma.customer.upsert({
      where: {
        tenantId_docType_docNumber: {
          tenantId,
          docType,
          docNumber,
        },
      },
      create: {
        tenantId,
        docType,
        docNumber,
        name: dto.name.trim(),
        email: dto.email?.trim() || null,
        phone: dto.phone?.trim() || null,
        address: dto.address?.trim() || null,
      },
      update: {
        name: dto.name.trim(),
        email: dto.email !== undefined ? dto.email.trim() || null : undefined,
        phone: dto.phone !== undefined ? dto.phone.trim() || null : undefined,
        address: dto.address !== undefined ? dto.address.trim() || null : undefined,
      },
    });
  }

  async update(tenantId: string, id: string, dto: UpdateCustomerDto) {
    const existing = await this.prisma.customer.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException("Cliente no encontrado");

    return this.prisma.customer.update({
      where: { id: existing.id },
      data: {
        docType: dto.docType,
        docNumber: dto.docNumber?.trim(),
        name: dto.name?.trim(),
        email: dto.email !== undefined ? dto.email.trim() || null : undefined,
        phone: dto.phone !== undefined ? dto.phone.trim() || null : undefined,
        address: dto.address !== undefined ? dto.address.trim() || null : undefined,
      },
    });
  }
}
