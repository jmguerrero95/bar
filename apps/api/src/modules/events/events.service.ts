import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PaymentMethod, SOCKET_EVENTS } from "@app/shared";
import * as crypto from "crypto";
import { PrismaService } from "../../core/prisma/prisma.service";
import {
  lockBranchRow,
  lockCashShiftRow,
  lockCoverTicketRow,
  lockTicketTierRow,
} from "../../core/prisma/tx-lock.util";
import { AuditService } from "../../core/audit/audit.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { PrintingService } from "../../core/printing/printing.service";
import { TelegramService } from "../../core/telegram/telegram.service";
import { resolveItemUnitCostCop } from "../../core/utils/bogota-date.util";
import type {
  ChangeEventStatusDto,
  CreateEventExpenseDto,
  CreateEventTicketTierDto,
  CreateTalentBookingDto,
  CreateVenueEventDto,
  IssueEventTicketDto,
  UpdateEventTicketTierDto,
  UpdateOccupancyDto,
  UpdateTalentBookingDto,
  UpdateVenueEventDto,
} from "./events.dto";

const TICKET_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function generateEventTicketCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += TICKET_ALPHABET[bytes[i] % TICKET_ALPHABET.length];
  }
  return `E-${suffix}`;
}

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
    @Optional() private readonly printing?: PrintingService,
    @Optional() private readonly telegram?: TelegramService,
  ) {}

  // ==========================================
  // EVENTS CRUD & LIFECYCLE
  // ==========================================

  async listEvents(tenantId: string, branchId: string, status?: string) {
    return this.prisma.venueEvent.findMany({
      where: {
        tenantId,
        branchId,
        ...(status
          ? { status: status as "PLANNED" | "ACTIVE" | "COMPLETED" | "CANCELLED" }
          : {}),
      },
      orderBy: [{ status: "asc" }, { eventDate: "desc" }],
      include: {
        ticketTiers: { orderBy: { priceCop: "asc" } },
        _count: {
          select: {
            artists: true,
            reservations: true,
            expenses: true,
            coverTickets: true,
          },
        },
      },
    });
  }

  async getActiveEvent(tenantId: string, branchId: string) {
    const [branch, event] = await Promise.all([
      this.prisma.branch.findFirst({
        where: { id: branchId, tenantId },
        select: { id: true, name: true, maxCapacity: true, currentOccupancy: true },
      }),
      this.prisma.venueEvent.findFirst({
        where: { tenantId, branchId, status: "ACTIVE" },
        include: {
          ticketTiers: {
            where: { isActive: true },
            orderBy: { priceCop: "asc" },
          },
        },
      }),
    ]);

    return {
      event,
      occupancy: {
        currentOccupancy: branch?.currentOccupancy ?? 0,
        maxCapacity: branch?.maxCapacity ?? 0,
      },
    };
  }

  async createEvent(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateVenueEventDto,
  ) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) {
      throw new BadRequestException("La hora de fin debe ser posterior al inicio del evento");
    }

    const created = await this.prisma.venueEvent.create({
      data: {
        tenantId,
        branchId,
        name: dto.name,
        description: dto.description ?? null,
        eventDate: new Date(dto.eventDate),
        startsAt,
        endsAt,
        maxCapacity: dto.maxCapacity ?? 0,
        vipMinConsumptionOverrideCop: dto.vipMinConsumptionOverrideCop ?? null,
        vipDepositOverrideCop: dto.vipDepositOverrideCop ?? null,
        coverCommissionOverridePct: dto.coverCommissionOverridePct ?? null,
        vipCommissionOverridePct: dto.vipCommissionOverridePct ?? null,
        notes: dto.notes ?? null,
        createdById: userId,
      },
      include: { ticketTiers: true },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "EVENT_CREATED",
      entity: "VenueEvent",
      entityId: created.id,
      metadata: { name: created.name, startsAt: dto.startsAt },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.EVENT_UPDATED, {
      eventId: created.id,
      status: created.status,
    });
    return created;
  }

  async updateEvent(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateVenueEventDto,
  ) {
    const existing = await this.prisma.venueEvent.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Evento no encontrado");

    const startsAt = dto.startsAt ? new Date(dto.startsAt) : existing.startsAt;
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : existing.endsAt;
    if (endsAt <= startsAt) {
      throw new BadRequestException("La hora de fin debe ser posterior al inicio");
    }

    const updated = await this.prisma.venueEvent.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.eventDate !== undefined ? { eventDate: new Date(dto.eventDate) } : {}),
        ...(dto.startsAt !== undefined ? { startsAt } : {}),
        ...(dto.endsAt !== undefined ? { endsAt } : {}),
        ...(dto.maxCapacity !== undefined ? { maxCapacity: dto.maxCapacity } : {}),
        ...(dto.vipMinConsumptionOverrideCop !== undefined
          ? { vipMinConsumptionOverrideCop: dto.vipMinConsumptionOverrideCop }
          : {}),
        ...(dto.vipDepositOverrideCop !== undefined
          ? { vipDepositOverrideCop: dto.vipDepositOverrideCop }
          : {}),
        ...(dto.coverCommissionOverridePct !== undefined
          ? { coverCommissionOverridePct: dto.coverCommissionOverridePct }
          : {}),
        ...(dto.vipCommissionOverridePct !== undefined
          ? { vipCommissionOverridePct: dto.vipCommissionOverridePct }
          : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      },
      include: { ticketTiers: true },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "EVENT_UPDATED",
      entity: "VenueEvent",
      entityId: updated.id,
      metadata: { name: updated.name },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.EVENT_UPDATED, {
      eventId: updated.id,
      status: updated.status,
    });
    return updated;
  }

  async changeEventStatus(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: ChangeEventStatusDto,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockBranchRow(tx, branchId);
      const existing = await tx.venueEvent.findFirst({
        where: { id, tenantId, branchId },
      });
      if (!existing) throw new NotFoundException("Evento no encontrado");

      if (dto.status === "ACTIVE") {
        // EN: Only one ACTIVE event may run per branch so VIP overrides and event P&L linking remain unambiguous.
        // ES: Solo puede existir un evento ACTIVE por sede para evitar ambigüedades en mínimos VIP y P&L.
        const anotherActive = await tx.venueEvent.findFirst({
          where: {
            tenantId,
            branchId,
            status: "ACTIVE",
            id: { not: existing.id },
          },
          select: { id: true, name: true },
        });
        if (anotherActive) {
          throw new ConflictException(
            `Ya hay un evento activo (${anotherActive.name}); finalízalo antes de activar otro`,
          );
        }

        if (existing.maxCapacity > 0) {
          const branch = await tx.branch.findUnique({
            where: { id: branchId },
            select: { maxCapacity: true },
          });
          if (branch && branch.maxCapacity === 0) {
            await tx.branch.update({
              where: { id: branchId },
              data: { maxCapacity: existing.maxCapacity },
            });
          }
        }
      }

      return tx.venueEvent.update({
        where: { id: existing.id },
        data: { status: dto.status },
      });
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "EVENT_STATUS_CHANGED",
      entity: "VenueEvent",
      entityId: updated.id,
      metadata: { status: dto.status, name: updated.name },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.EVENT_UPDATED, {
      eventId: updated.id,
      status: updated.status,
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.OCCUPANCY_UPDATED, {
      eventId: updated.id,
    });
    return updated;
  }

  // ==========================================
  // TICKET TIERS, ISSUANCE & SINGLE-ENTRY CHECK-IN
  // ==========================================

  async createTicketTier(
    tenantId: string,
    branchId: string,
    eventId: string,
    dto: CreateEventTicketTierDto,
  ) {
    const event = await this.prisma.venueEvent.findFirst({
      where: { id: eventId, tenantId, branchId },
      select: { id: true },
    });
    if (!event) throw new NotFoundException("Evento no encontrado");

    try {
      const tier = await this.prisma.eventTicketTier.create({
        data: {
          tenantId,
          branchId,
          eventId,
          name: dto.name,
          priceCop: dto.priceCop,
          consumableCop: dto.consumableCop,
          quota: dto.quota ?? 0,
          validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
          isActive: dto.isActive ?? true,
        },
      });
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.EVENT_UPDATED, {
        eventId,
      });
      return tier;
    } catch (err) {
      if ((err as { code?: string })?.code === "P2002") {
        throw new ConflictException("Ya existe una localidad con ese nombre en este evento");
      }
      throw err;
    }
  }

  async updateTicketTier(
    tenantId: string,
    branchId: string,
    eventId: string,
    tierId: string,
    dto: UpdateEventTicketTierDto,
  ) {
    const existing = await this.prisma.eventTicketTier.findFirst({
      where: { id: tierId, eventId, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Localidad no encontrada");

    const nextPrice = dto.priceCop ?? existing.priceCop;
    const nextConsumable = dto.consumableCop ?? existing.consumableCop;
    if (nextConsumable > nextPrice) {
      throw new BadRequestException(
        "El saldo consumible no puede superar el precio de la localidad",
      );
    }

    const updated = await this.prisma.eventTicketTier.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.priceCop !== undefined ? { priceCop: dto.priceCop } : {}),
        ...(dto.consumableCop !== undefined ? { consumableCop: dto.consumableCop } : {}),
        ...(dto.quota !== undefined ? { quota: dto.quota } : {}),
        ...(dto.validUntil !== undefined
          ? { validUntil: dto.validUntil ? new Date(dto.validUntil) : null }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.EVENT_UPDATED, {
      eventId,
    });
    return updated;
  }

  async issueEventTickets(
    tenantId: string,
    branchId: string,
    userId: string,
    eventId: string,
    dto: IssueEventTicketDto,
  ) {
    const qty = dto.quantity ?? 1;

    const { tickets, tier, event, promoterName, totalCollectedCop, shift } =
      await this.prisma.$transaction(async (tx) => {
        await lockTicketTierRow(tx, dto.ticketTierId);

        const foundTier = await tx.eventTicketTier.findFirst({
          where: { id: dto.ticketTierId, eventId, tenantId, branchId },
          include: { event: true },
        });
        if (!foundTier) throw new NotFoundException("Localidad del evento no encontrada");
        if (!foundTier.isActive) {
          throw new BadRequestException("Esta localidad está desactivada");
        }
        if (
          foundTier.event.status === "CANCELLED" ||
          foundTier.event.status === "COMPLETED"
        ) {
          throw new BadRequestException("No se pueden emitir boletas para un evento cerrado");
        }

        // EN: Atomic quota check under row-level FOR UPDATE lock prevents overselling.
        // ES: Validación atómica de cupo bajo bloqueo FOR UPDATE para evitar sobreventa.
        if (foundTier.quota > 0 && foundTier.soldCount + qty > foundTier.quota) {
          throw new ConflictException(
            `Cupo insuficiente en ${foundTier.name} (disponibles: ${Math.max(0, foundTier.quota - foundTier.soldCount)})`,
          );
        }

        const totalCop = foundTier.priceCop * qty;
        let targetShift: { id: string; cashRegisterId: string; status: string } | null = null;

        if (dto.chargeToShift !== false && totalCop > 0) {
          if (dto.cashRegisterId) {
            targetShift = await tx.cashShift.findFirst({
              where: {
                tenantId,
                branchId,
                cashRegisterId: dto.cashRegisterId,
                status: "OPEN",
              },
              select: { id: true, cashRegisterId: true, status: true },
            });
            if (!targetShift) {
              throw new BadRequestException("La caja seleccionada no tiene turno abierto");
            }
          } else {
            const openShifts = await tx.cashShift.findMany({
              where: { tenantId, branchId, status: "OPEN" },
              orderBy: { openedAt: "asc" },
              select: { id: true, cashRegisterId: true, status: true },
            });
            if (openShifts.length === 0) {
              throw new BadRequestException(
                "No hay turno abierto. Marca 'Preventa fuera de turno' o abre caja primero",
              );
            }
            if (openShifts.length > 1) {
              throw new BadRequestException(
                "Hay varias cajas abiertas; selecciona la caja receptora",
              );
            }
            targetShift = openShifts[0];
          }

          await lockCashShiftRow(tx, targetShift.id);
        }

        let promoter: { id: string; name: string } | null = null;
        if (dto.promoterId) {
          promoter = await tx.promoter.findFirst({
            where: { id: dto.promoterId, tenantId, isActive: true },
            select: { id: true, name: true },
          });
          if (!promoter) throw new BadRequestException("Promotor RRPP inválido o inactivo");
        }

        const expiresAt = foundTier.validUntil ?? foundTier.event.endsAt;
        // EN: Entry-only tickets have 0 consumable balance so bartenders cannot redeem them at the bar,
        //     while door check-in validates checkedInAt === null and status !== CANCELLED.
        // ES: Boletas solo-entrada nacen sin saldo consumible (EXHAUSTED) para barra, pero válidas para ingreso único en puerta.
        const initialStatus = foundTier.consumableCop > 0 ? "ACTIVE" : "EXHAUSTED";
        const createdTickets = [];

        for (let i = 0; i < qty; i++) {
          let created = null;
          for (let attempt = 0; attempt < 10; attempt++) {
            const code = generateEventTicketCode();
            const exists = await tx.coverTicket.findUnique({
              where: { branchId_code: { branchId, code } },
              select: { id: true },
            });
            if (exists) continue;
            try {
              created = await tx.coverTicket.create({
                data: {
                  tenantId,
                  branchId,
                  cashShiftId: targetShift?.id ?? null,
                  eventId,
                  ticketTierId: foundTier.id,
                  code,
                  faceValueCop: foundTier.priceCop,
                  remainingBalanceCop: foundTier.consumableCop,
                  paymentMethod: dto.paymentMethod as PaymentMethod,
                  status: initialStatus,
                  soldById: userId,
                  promoterId: promoter?.id ?? null,
                  customerDoc: dto.customerDoc?.trim() || null,
                  customerName: dto.customerName?.trim() || null,
                  expiresAt,
                },
              });
              break;
            } catch (err) {
              if ((err as { code?: string })?.code === "P2002" && attempt < 9) continue;
              throw err;
            }
          }
          if (!created) {
            throw new ConflictException("No se pudo generar un código único de boleta");
          }
          createdTickets.push(created);
        }

        await tx.eventTicketTier.update({
          where: { id: foundTier.id },
          data: { soldCount: { increment: qty } },
        });

        if (targetShift && totalCop > 0) {
          await tx.cashShift.update({
            where: { id: targetShift.id },
            data: { grossPaymentsCop: { increment: totalCop } },
          });
        }

        return {
          tickets: createdTickets,
          tier: foundTier,
          event: foundTier.event,
          promoterName: promoter?.name ?? null,
          totalCollectedCop: totalCop,
          shift: targetShift,
        };
      });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "EVENT_TICKET_ISSUED",
      entity: "CoverTicket",
      entityId: tickets[0]?.id,
      metadata: {
        eventId: event.id,
        eventName: event.name,
        tierName: tier.name,
        quantity: qty,
        totalCollectedCop,
        chargeToShift: Boolean(shift),
        codes: tickets.map((t) => t.code),
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.EVENT_UPDATED, {
      eventId: event.id,
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.COVER_UPDATED, {
      action: "EVENT_TICKET_ISSUED",
      count: tickets.length,
    });
    if (shift) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.SHIFT_UPDATED, {
        shiftId: shift.id,
        cashRegisterId: shift.cashRegisterId,
        status: shift.status,
      });
    }

    void this.printing?.enqueueCoverTickets(
      tenantId,
      branchId,
      tickets.map((t) => ({
        code: t.code,
        faceValueCop: t.faceValueCop,
        expiresAt: t.expiresAt.toISOString(),
        promoterName: promoterName ?? tier.name,
      })),
    );

    return {
      totalCollectedCop,
      eventName: event.name,
      tierName: tier.name,
      tickets: tickets.map((t) => ({
        ...t,
        tierName: tier.name,
        promoterName,
      })),
    };
  }

  async checkInTicket(
    tenantId: string,
    branchId: string,
    userId: string,
    rawCode: string,
  ) {
    const code = rawCode.trim().toUpperCase();
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      await lockCoverTicketRow(tx, branchId, code);
      const ticket = await tx.coverTicket.findFirst({
        where: { tenantId, branchId, code },
        include: {
          ticketTier: { select: { name: true, validUntil: true, consumableCop: true } },
          event: { select: { id: true, name: true } },
          promoter: { select: { name: true } },
        },
      });
      if (!ticket) {
        throw new NotFoundException("Código de boleta/cover no encontrado en esta sede");
      }
      if (ticket.status === "CANCELLED") {
        throw new BadRequestException("Esta boleta fue anulada");
      }
      if (ticket.checkedInAt) {
        const timeStr = new Intl.DateTimeFormat("es-CO", {
          timeZone: "America/Bogota",
          hour: "2-digit",
          minute: "2-digit",
        }).format(ticket.checkedInAt);
        throw new ConflictException(
          `Esta boleta YA ingresó a las ${timeStr}. Posible intento de reingreso`,
        );
      }
      if (ticket.ticketTier?.validUntil && ticket.ticketTier.validUntil < now) {
        throw new BadRequestException(
          `Hora límite de ingreso vencida para localidad ${ticket.ticketTier.name}`,
        );
      }
      if (ticket.expiresAt < now) {
        throw new BadRequestException("La vigencia de esta boleta ha expirado");
      }

      const updatedTicket = await tx.coverTicket.update({
        where: { id: ticket.id },
        data: { checkedInAt: now },
      });

      await lockBranchRow(tx, branchId);
      const branch = await tx.branch.update({
        where: { id: branchId },
        data: { currentOccupancy: { increment: 1 } },
        select: { currentOccupancy: true, maxCapacity: true },
      });

      if (ticket.eventId) {
        await tx.venueEvent.update({
          where: { id: ticket.eventId },
          data: { currentOccupancy: { increment: 1 } },
        });
      }

      return { ticket, updatedTicket, branch };
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "EVENT_TICKET_CHECKIN",
      entity: "CoverTicket",
      entityId: result.ticket.id,
      metadata: {
        code: result.ticket.code,
        eventId: result.ticket.eventId,
        tierName: result.ticket.ticketTier?.name ?? null,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.OCCUPANCY_UPDATED, {
      currentOccupancy: result.branch.currentOccupancy,
      maxCapacity: result.branch.maxCapacity,
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.COVER_UPDATED, {
      action: "CHECKIN",
      code: result.ticket.code,
    });

    return {
      ok: true,
      code: result.ticket.code,
      customerName: result.ticket.customerName,
      tierName: result.ticket.ticketTier?.name ?? "Cover Taquilla",
      eventName: result.ticket.event?.name ?? null,
      promoterName: result.ticket.promoter?.name ?? null,
      consumableBalanceCop: result.ticket.remainingBalanceCop,
      checkedInAt: result.updatedTicket.checkedInAt,
      currentOccupancy: result.branch.currentOccupancy,
      maxCapacity: result.branch.maxCapacity,
    };
  }

  // ==========================================
  // EVENT REAL P&L (PROFIT & LOSS)
  // ==========================================

  async getEventPnl(tenantId: string, branchId: string, eventId: string) {
    const event = await this.prisma.venueEvent.findFirst({
      where: { id: eventId, tenantId, branchId },
      include: {
        ticketTiers: { orderBy: { priceCop: "asc" } },
        artists: { orderBy: { startsAt: "asc" } },
        expenses: { orderBy: { paidAt: "desc" } },
      },
    });
    if (!event) throw new NotFoundException("Evento no encontrado");

    const [orders, tickets] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          tenantId,
          branchId,
          status: "PAID",
          OR: [
            { eventId: event.id },
            {
              eventId: null,
              openedAt: { gte: event.startsAt, lte: event.endsAt },
            },
          ],
        },
        include: {
          table: { select: { isVip: true } },
          promoter: { select: { id: true, commissionVipPct: true } },
          items: {
            where: { status: { not: "VOIDED" } },
            select: {
              quantity: true,
              unitCostCop: true,
              product: { select: { costCop: true } },
            },
          },
        },
      }),
      this.prisma.coverTicket.findMany({
        where: {
          tenantId,
          branchId,
          eventId: event.id,
          status: { not: "CANCELLED" },
        },
        include: {
          ticketTier: { select: { id: true, name: true } },
          promoter: { select: { id: true, commissionCoverPct: true } },
          redemptions: { select: { amountCop: true } },
        },
      }),
    ]);

    let ordersSalesCop = 0;
    let ordersCogsCop = 0;
    let vipCommissionsCop = 0;
    for (const o of orders) {
      ordersSalesCop += Math.max(0, o.totalCop - o.tipCop);
      for (const item of o.items) {
        const unitCost = resolveItemUnitCostCop(item);
        ordersCogsCop += item.quantity * unitCost;
      }
      if (o.promoter && o.table?.isVip) {
        const pct = event.vipCommissionOverridePct ?? o.promoter.commissionVipPct;
        const netConsumption = Math.max(0, o.subtotalCop - o.discountCop);
        vipCommissionsCop += Math.round((netConsumption * pct) / 100);
      }
    }

    let ticketsRevenueCop = 0;
    let ticketsRedeemedCop = 0;
    let coverCommissionsCop = 0;
    let attendanceCount = 0;
    const tierMap = new Map<
      string,
      { tierId: string; name: string; sold: number; checkedIn: number; revenueCop: number }
    >();

    for (const t of event.ticketTiers) {
      tierMap.set(t.id, {
        tierId: t.id,
        name: t.name,
        sold: 0,
        checkedIn: 0,
        revenueCop: 0,
      });
    }

    for (const ticket of tickets) {
      ticketsRevenueCop += ticket.faceValueCop;
      if (ticket.checkedInAt) attendanceCount += 1;
      for (const red of ticket.redemptions) {
        ticketsRedeemedCop += red.amountCop;
      }
      if (ticket.promoter) {
        const pct = event.coverCommissionOverridePct ?? ticket.promoter.commissionCoverPct;
        coverCommissionsCop += Math.round((ticket.faceValueCop * pct) / 100);
      }
      if (ticket.ticketTierId) {
        const bucket = tierMap.get(ticket.ticketTierId) ?? {
          tierId: ticket.ticketTierId,
          name: ticket.ticketTier?.name ?? "Localidad",
          sold: 0,
          checkedIn: 0,
          revenueCop: 0,
        };
        bucket.sold += 1;
        if (ticket.checkedInAt) bucket.checkedIn += 1;
        bucket.revenueCop += ticket.faceValueCop;
        tierMap.set(ticket.ticketTierId, bucket);
      }
    }

    // EN: Net event revenue subtracts redeemed cover balances from ticket revenue because the
    //     full order consumption is already counted inside ordersSalesCop (avoids double counting).
    // ES: El ingreso neto resta los saldos redimidos de boletas porque el consumo ya figura completo en ordersSalesCop.
    const netRevenueCop = ordersSalesCop + ticketsRevenueCop - ticketsRedeemedCop;

    const talentCommittedCop = event.artists
      .filter((a) => a.status !== "CANCELLED")
      .reduce((sum, a) => sum + a.agreedFeeCop, 0);

    let talentPaidCop = 0;
    let productionExpensesCop = 0;
    for (const exp of event.expenses) {
      if (exp.talentBookingId) talentPaidCop += exp.amountCop;
      else productionExpensesCop += exp.amountCop;
    }

    const effectiveTalentCostCop = Math.max(talentCommittedCop, talentPaidCop);
    const promoterCommissionsCop = coverCommissionsCop + vipCommissionsCop;
    const totalExpensesCop =
      effectiveTalentCostCop + productionExpensesCop + promoterCommissionsCop;
    const netProfitCop = netRevenueCop - ordersCogsCop - totalExpensesCop;

    return {
      event: {
        id: event.id,
        name: event.name,
        status: event.status,
        eventDate: event.eventDate,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        maxCapacity: event.maxCapacity,
        currentOccupancy: event.currentOccupancy,
      },
      summary: {
        ordersCount: orders.length,
        ordersSalesCop,
        ordersCogsCop,
        ticketsSoldCount: tickets.length,
        attendanceCount,
        ticketsRevenueCop,
        ticketsRedeemedCop,
        netRevenueCop,
        talentCommittedCop,
        talentPaidCop,
        effectiveTalentCostCop,
        productionExpensesCop,
        promoterCommissionsCop,
        totalExpensesCop,
        netProfitCop,
      },
      ticketsByTier: Array.from(tierMap.values()),
      artists: event.artists,
      expenses: event.expenses,
    };
  }

  // ==========================================
  // TALENT / ARTISTS AGENDA & OFF-SHIFT EXPENSES
  // ==========================================

  async listTalent(
    tenantId: string,
    branchId: string,
    query: { eventId?: string; status?: string },
  ) {
    return this.prisma.talentBooking.findMany({
      where: {
        tenantId,
        branchId,
        ...(query.eventId ? { eventId: query.eventId } : {}),
        ...(query.status
          ? { status: query.status as "DRAFT" | "CONFIRMED" | "PERFORMED" | "CANCELLED" }
          : {}),
      },
      orderBy: { startsAt: "asc" },
      include: {
        event: { select: { id: true, name: true, status: true } },
        managerUser: { select: { id: true, name: true } },
        expenses: { orderBy: { paidAt: "desc" } },
      },
    });
  }

  async createTalent(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateTalentBookingDto,
  ) {
    if (dto.eventId) {
      const ev = await this.prisma.venueEvent.findFirst({
        where: { id: dto.eventId, tenantId, branchId },
        select: { id: true },
      });
      if (!ev) throw new BadRequestException("Evento asociado inválido");
    }
    if (dto.managerUserId) {
      const mgr = await this.prisma.user.findFirst({
        where: { id: dto.managerUserId, tenantId, isActive: true },
        select: { id: true },
      });
      if (!mgr) throw new BadRequestException("Encargado interno inválido");
    }

    const created = await this.prisma.talentBooking.create({
      data: {
        tenantId,
        branchId,
        eventId: dto.eventId ?? null,
        artistName: dto.artistName,
        category: dto.category,
        startsAt: new Date(dto.startsAt),
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        soundcheckAt: dto.soundcheckAt ? new Date(dto.soundcheckAt) : null,
        contactName: dto.contactName ?? null,
        contactPhone: dto.contactPhone ?? null,
        contactDoc: dto.contactDoc ?? null,
        managerUserId: dto.managerUserId ?? null,
        agreedFeeCop: dto.agreedFeeCop ?? 0,
        status: dto.status ?? "CONFIRMED",
        riderNotes: dto.riderNotes ?? null,
      },
      include: {
        event: { select: { id: true, name: true, status: true } },
        managerUser: { select: { id: true, name: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "TALENT_BOOKED",
      entity: "TalentBooking",
      entityId: created.id,
      metadata: {
        artistName: created.artistName,
        category: created.category,
        agreedFeeCop: created.agreedFeeCop,
      },
    });
    return created;
  }

  async updateTalent(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateTalentBookingDto,
  ) {
    const existing = await this.prisma.talentBooking.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Reserva de artista no encontrada");

    const updated = await this.prisma.talentBooking.update({
      where: { id: existing.id },
      data: {
        ...(dto.eventId !== undefined ? { eventId: dto.eventId } : {}),
        ...(dto.artistName !== undefined ? { artistName: dto.artistName } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.startsAt !== undefined ? { startsAt: new Date(dto.startsAt) } : {}),
        ...(dto.endsAt !== undefined
          ? { endsAt: dto.endsAt ? new Date(dto.endsAt) : null }
          : {}),
        ...(dto.soundcheckAt !== undefined
          ? { soundcheckAt: dto.soundcheckAt ? new Date(dto.soundcheckAt) : null }
          : {}),
        ...(dto.contactName !== undefined ? { contactName: dto.contactName } : {}),
        ...(dto.contactPhone !== undefined ? { contactPhone: dto.contactPhone } : {}),
        ...(dto.contactDoc !== undefined ? { contactDoc: dto.contactDoc } : {}),
        ...(dto.managerUserId !== undefined ? { managerUserId: dto.managerUserId } : {}),
        ...(dto.agreedFeeCop !== undefined ? { agreedFeeCop: dto.agreedFeeCop } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.riderNotes !== undefined ? { riderNotes: dto.riderNotes } : {}),
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "TALENT_UPDATED",
      entity: "TalentBooking",
      entityId: updated.id,
      metadata: { artistName: updated.artistName, status: updated.status },
    });
    return updated;
  }

  async notifyTalentTelegram(tenantId: string, branchId: string, id: string) {
    if (!this.telegram) {
      return { ok: false, message: "Servicio de Telegram no disponible" };
    }
    const booking = await this.prisma.talentBooking.findFirst({
      where: { id, tenantId, branchId },
      include: {
        event: { select: { name: true } },
        managerUser: { select: { name: true } },
      },
    });
    if (!booking) throw new NotFoundException("Artista no encontrado");

    return this.telegram.sendTalentReminder(tenantId, branchId, {
      artistName: booking.artistName,
      category: booking.category,
      eventName: booking.event?.name ?? null,
      startsAt: booking.startsAt,
      soundcheckAt: booking.soundcheckAt,
      agreedFeeCop: booking.agreedFeeCop,
      paidCop: booking.paidCop,
      contactName: booking.contactName,
      contactPhone: booking.contactPhone,
      managerName: booking.managerUser?.name ?? null,
    });
  }

  async listExpenses(
    tenantId: string,
    branchId: string,
    query: { eventId?: string; talentBookingId?: string },
  ) {
    return this.prisma.eventExpense.findMany({
      where: {
        tenantId,
        branchId,
        ...(query.eventId ? { eventId: query.eventId } : {}),
        ...(query.talentBookingId ? { talentBookingId: query.talentBookingId } : {}),
      },
      orderBy: { paidAt: "desc" },
      include: {
        event: { select: { id: true, name: true } },
        talentBooking: { select: { id: true, artistName: true } },
        recordedBy: { select: { id: true, name: true } },
      },
    });
  }

  async recordExpense(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateEventExpenseDto,
  ) {
    const expense = await this.prisma.$transaction(async (tx) => {
      let resolvedEventId = dto.eventId ?? null;

      if (dto.talentBookingId) {
        const talent = await tx.talentBooking.findFirst({
          where: { id: dto.talentBookingId, tenantId, branchId },
        });
        if (!talent) throw new BadRequestException("Artista inválido en esta sede");
        if (!resolvedEventId && talent.eventId) {
          resolvedEventId = talent.eventId;
        }
        await tx.talentBooking.update({
          where: { id: talent.id },
          data: { paidCop: { increment: dto.amountCop } },
        });
      }

      if (resolvedEventId) {
        const ev = await tx.venueEvent.findFirst({
          where: { id: resolvedEventId, tenantId, branchId },
          select: { id: true },
        });
        if (!ev) throw new BadRequestException("Evento inválido en esta sede");
      }

      return tx.eventExpense.create({
        data: {
          tenantId,
          branchId,
          eventId: resolvedEventId,
          talentBookingId: dto.talentBookingId ?? null,
          concept: dto.concept,
          amountCop: dto.amountCop,
          paymentSource: dto.paymentSource,
          reference: dto.reference ?? null,
          paidAt: dto.paidAt ? new Date(dto.paidAt) : new Date(),
          recordedById: userId,
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "EVENT_EXPENSE_RECORDED",
      entity: "EventExpense",
      entityId: expense.id,
      metadata: {
        concept: expense.concept,
        amountCop: expense.amountCop,
        paymentSource: expense.paymentSource,
        eventId: expense.eventId,
        talentBookingId: expense.talentBookingId,
      },
    });
    return expense;
  }

  // ==========================================
  // LIVE OCCUPANCY COUNTER
  // ==========================================

  async getOccupancy(tenantId: string, branchId: string) {
    const [branch, activeEvent] = await Promise.all([
      this.prisma.branch.findFirst({
        where: { id: branchId, tenantId },
        select: { currentOccupancy: true, maxCapacity: true },
      }),
      this.prisma.venueEvent.findFirst({
        where: { tenantId, branchId, status: "ACTIVE" },
        select: { id: true, name: true, maxCapacity: true, currentOccupancy: true },
      }),
    ]);

    return {
      currentOccupancy: branch?.currentOccupancy ?? 0,
      maxCapacity: branch?.maxCapacity ?? 0,
      activeEvent,
    };
  }

  async updateOccupancy(
    tenantId: string,
    branchId: string,
    dto: UpdateOccupancyDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockBranchRow(tx, branchId);
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenantId },
        select: { id: true, currentOccupancy: true, maxCapacity: true },
      });
      if (!branch) throw new NotFoundException("Sede no encontrada");

      const nextOccupancy = dto.reset
        ? 0
        : Math.max(0, branch.currentOccupancy + (dto.delta ?? 0));
      const nextMaxCapacity =
        dto.maxCapacity !== undefined ? dto.maxCapacity : branch.maxCapacity;

      const updatedBranch = await tx.branch.update({
        where: { id: branch.id },
        data: {
          currentOccupancy: nextOccupancy,
          maxCapacity: nextMaxCapacity,
        },
        select: { currentOccupancy: true, maxCapacity: true },
      });

      const activeEvent = await tx.venueEvent.findFirst({
        where: { tenantId, branchId, status: "ACTIVE" },
        select: { id: true, currentOccupancy: true },
      });
      if (activeEvent && (dto.reset || (dto.delta !== undefined && dto.delta !== 0))) {
        const nextEventOcc = dto.reset
          ? 0
          : Math.max(0, activeEvent.currentOccupancy + (dto.delta ?? 0));
        await tx.venueEvent.update({
          where: { id: activeEvent.id },
          data: {
            currentOccupancy: nextEventOcc,
            ...(dto.maxCapacity !== undefined ? { maxCapacity: dto.maxCapacity } : {}),
          },
        });
      }

      return updatedBranch;
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.OCCUPANCY_UPDATED, result);
    return result;
  }
}
