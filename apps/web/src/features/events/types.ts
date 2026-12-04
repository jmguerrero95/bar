import type {
  BookingStatus,
  EventExpenseSource,
  EventStatus,
  TalentCategory,
} from "@app/shared";

export interface EventTicketTierRow {
  id: string;
  eventId: string;
  name: string;
  priceCop: number;
  consumableCop: number;
  quota: number;
  soldCount: number;
  validUntil: string | null;
  isActive: boolean;
}

export interface VenueEventRow {
  id: string;
  name: string;
  description: string | null;
  eventDate: string;
  startsAt: string;
  endsAt: string;
  status: EventStatus;
  maxCapacity: number;
  currentOccupancy: number;
  vipMinConsumptionOverrideCop: number | null;
  vipDepositOverrideCop: number | null;
  coverCommissionOverridePct: number | null;
  vipCommissionOverridePct: number | null;
  notes: string | null;
  ticketTiers: EventTicketTierRow[];
  _count?: {
    artists: number;
    reservations: number;
    expenses: number;
    coverTickets: number;
  };
}

export interface EventExpenseRow {
  id: string;
  eventId: string | null;
  talentBookingId: string | null;
  concept: string;
  amountCop: number;
  paymentSource: EventExpenseSource;
  reference: string | null;
  paidAt: string;
  event?: { id: string; name: string } | null;
  talentBooking?: { id: string; artistName: string } | null;
  recordedBy?: { id: string; name: string } | null;
}

export interface TalentBookingRow {
  id: string;
  eventId: string | null;
  artistName: string;
  category: TalentCategory;
  startsAt: string;
  endsAt: string | null;
  soundcheckAt: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactDoc: string | null;
  managerUserId: string | null;
  agreedFeeCop: number;
  paidCop: number;
  status: BookingStatus;
  riderNotes: string | null;
  event?: { id: string; name: string; status: EventStatus } | null;
  managerUser?: { id: string; name: string } | null;
  expenses?: EventExpenseRow[];
}

export interface EventPnlReport {
  event: {
    id: string;
    name: string;
    status: EventStatus;
    eventDate: string;
    startsAt: string;
    endsAt: string;
    maxCapacity: number;
    currentOccupancy: number;
  };
  summary: {
    ordersCount: number;
    ordersSalesCop: number;
    ordersCogsCop: number;
    ticketsSoldCount: number;
    attendanceCount: number;
    ticketsRevenueCop: number;
    ticketsRedeemedCop: number;
    netRevenueCop: number;
    talentCommittedCop: number;
    talentPaidCop: number;
    effectiveTalentCostCop: number;
    productionExpensesCop: number;
    promoterCommissionsCop: number;
    totalExpensesCop: number;
    netProfitCop: number;
  };
  ticketsByTier: {
    tierId: string;
    name: string;
    sold: number;
    checkedIn: number;
    revenueCop: number;
  }[];
  artists: TalentBookingRow[];
  expenses: EventExpenseRow[];
}

export interface OccupancyState {
  currentOccupancy: number;
  maxCapacity: number;
  activeEvent?: {
    id: string;
    name: string;
    maxCapacity: number;
    currentOccupancy: number;
  } | null;
}

export function toBogotaDateTimeLocal(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

export function bogotaLocalToIso(localValue: string): string {
  if (!localValue) return new Date().toISOString();
  return new Date(`${localValue}:00.000-05:00`).toISOString();
}

export function todayBogotaDateStr(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(
    new Date(),
  );
}

export function formatBogotaDateTime(iso: string): string {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
