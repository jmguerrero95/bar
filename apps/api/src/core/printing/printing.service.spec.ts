import { describe, expect, it, vi } from "vitest";
import { PrintingService } from "./printing.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuditService } from "../audit/audit.service";
import type { PrintAgentGateway } from "../realtime/print-agent.gateway";

function createHarness() {
  const prisma = {
    printer: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    printJob: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  const audit = { log: vi.fn().mockResolvedValue(undefined) };
  const printAgent = { isAgentOnline: vi.fn().mockReturnValue(true) };

  const service = new PrintingService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    printAgent as unknown as PrintAgentGateway,
  );

  return { service, prisma };
}

describe("PrintingService history limits", () => {
  it("limita recentJobs en listPrinters entre 1 y 50 con valor por defecto 10", async () => {
    const { service, prisma } = createHarness();

    await service.listPrinters("tenant-1", "branch-1");
    expect(prisma.printJob.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 10 }),
    );

    await service.listPrinters("tenant-1", "branch-1", 200);
    expect(prisma.printJob.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 50 }),
    );

    await service.listPrinters("tenant-1", "branch-1", 0);
    expect(prisma.printJob.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 10 }),
    );
  });

  it("consulta historial ordenado descendente incluyendo nombre de impresora", async () => {
    const { service, prisma } = createHarness();

    await service.listPrintJobs("tenant-1", "branch-1", 25);

    expect(prisma.printJob.findMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant-1", branchId: "branch-1" },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { printer: { select: { id: true, name: true } } },
    });
  });
});
