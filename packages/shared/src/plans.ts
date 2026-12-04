import { z } from "zod";
import type { PlanType } from "./enums";

export const TenantFeatureKeys = [
  "kds",
  "inventory",
  "nightclub",
  "printers",
  "telegram",
  "dian",
  "multiBranch",
  "events",
  "reservations",
  "bottleKeep",
  "barTransfers",
  "happyHour",
] as const;

export type TenantFeatureKey = (typeof TenantFeatureKeys)[number];
export type TenantFeatures = Record<TenantFeatureKey, boolean>;

export const BusinessModeValues = [
  "BAR_LOCAL",
  "GASTROBAR",
  "NIGHTCLUB",
  "FRANCHISE",
] as const;

export const BusinessModeSchema = z.enum(BusinessModeValues);
export type BusinessMode = z.infer<typeof BusinessModeSchema>;

export interface PlanDefinition {
  key: PlanType;
  name: string;
  shortLabel: string;
  tagline: string;
  monthlyPriceCop: number;
  extraBranchPriceCop: number;
  defaults: {
    maxBranches: number;
    maxDevices: number;
    maxStations: number;
    features: TenantFeatures;
  };
}

export const PLAN_CATALOG: Record<PlanType, PlanDefinition> = {
  SMALL: {
    key: "SMALL",
    name: "Plan Esencial",
    shortLabel: "Esencial",
    tagline: "Bares y tomaderos de 1 sede",
    monthlyPriceCop: 149000,
    extraBranchPriceCop: 0,
    defaults: {
      maxBranches: 1,
      maxDevices: 4,
      maxStations: 1,
      features: {
        kds: true,
        inventory: false,
        nightclub: false,
        printers: false,
        telegram: false,
        dian: false,
        multiBranch: false,
        events: false,
        reservations: true,
        bottleKeep: false,
        barTransfers: false,
        happyHour: true,
      },
    },
  },
  MEDIUM: {
    key: "MEDIUM",
    name: "Plan Pro",
    shortLabel: "Pro",
    tagline: "Gastrobares y bares grandes",
    monthlyPriceCop: 289000,
    extraBranchPriceCop: 0,
    defaults: {
      maxBranches: 1,
      maxDevices: 10,
      maxStations: 3,
      features: {
        kds: true,
        inventory: true,
        nightclub: false,
        printers: true,
        telegram: true,
        dian: false,
        multiBranch: false,
        events: true,
        reservations: true,
        bottleKeep: true,
        barTransfers: true,
        happyHour: true,
      },
    },
  },
  NIGHTCLUB: {
    key: "NIGHTCLUB",
    name: "Plan Discoteca VIP",
    shortLabel: "Discoteca VIP",
    tagline: "Palcos VIP, taquilla QR, RRPP y eventos",
    monthlyPriceCop: 449000,
    extraBranchPriceCop: 0,
    defaults: {
      maxBranches: 1,
      maxDevices: 18,
      maxStations: 5,
      features: {
        kds: true,
        inventory: true,
        nightclub: true,
        printers: true,
        telegram: true,
        dian: false,
        multiBranch: false,
        events: true,
        reservations: true,
        bottleKeep: true,
        barTransfers: true,
        happyHour: true,
      },
    },
  },
  LARGE: {
    key: "LARGE",
    name: "Plan Cadena / Franquicia",
    shortLabel: "Franquicia",
    tagline: "Cadenas multi-sede y consola HQ nacional",
    monthlyPriceCop: 690000,
    extraBranchPriceCop: 180000,
    defaults: {
      maxBranches: 5,
      maxDevices: 35,
      maxStations: 10,
      features: {
        kds: true,
        inventory: true,
        nightclub: true,
        printers: true,
        telegram: true,
        dian: false,
        multiBranch: true,
        events: true,
        reservations: true,
        bottleKeep: true,
        barTransfers: true,
        happyHour: true,
      },
    },
  },
  CUSTOM: {
    key: "CUSTOM",
    name: "Plan A Medida",
    shortLabel: "A Medida",
    tagline: "Tarifa y módulos negociados para el cliente",
    monthlyPriceCop: 0,
    extraBranchPriceCop: 0,
    defaults: {
      maxBranches: 1,
      maxDevices: 10,
      maxStations: 3,
      features: {
        kds: true,
        inventory: true,
        nightclub: false,
        printers: false,
        telegram: false,
        dian: false,
        multiBranch: false,
        events: false,
        reservations: true,
        bottleKeep: false,
        barTransfers: false,
        happyHour: true,
      },
    },
  },
};

export interface FeatureMeta {
  key: TenantFeatureKey;
  label: string;
  shortLabel: string;
  description: string;
  minPlan: PlanType;
}

export const FEATURE_META: FeatureMeta[] = [
  {
    key: "kds",
    label: "Monitor KDS Barra / Cocina",
    shortLabel: "KDS",
    description: "Cola en tiempo real, sonidos de alerta y avisos de ronda lista",
    minPlan: "SMALL",
  },
  {
    key: "reservations",
    label: "Reservas de Mesas y Palcos",
    shortLabel: "Reservas",
    description: "Agenda previa con abonos, WhatsApp y check-in en 1 toque",
    minPlan: "SMALL",
  },
  {
    key: "happyHour",
    label: "Happy Hour y Tarifas Programadas",
    shortLabel: "Happy Hour",
    description: "Descuentos o recargos automáticos por horario, día y carta QR",
    minPlan: "SMALL",
  },
  {
    key: "inventory",
    label: "Inventario Avanzado y Licor",
    shortLabel: "Inventario",
    description: "Costos, compras a proveedor, combos, tragos y conteo ciego de botellas",
    minPlan: "MEDIUM",
  },
  {
    key: "barTransfers",
    label: "Control de Barras y Traslados",
    shortLabel: "Barras",
    description: "Bodega central vs. existencias por barra con traslados auditados",
    minPlan: "MEDIUM",
  },
  {
    key: "bottleKeep",
    label: "Guarda de Botellas (Bottle Keep)",
    shortLabel: "Botellas VIP",
    description: "Custodia de botellas con código BK, nivel restante y ticket WhatsApp",
    minPlan: "MEDIUM",
  },
  {
    key: "events",
    label: "Eventos, Artistas/DJs y P&L",
    shortLabel: "Eventos",
    description: "Boletería QR puerta única, aforo en vivo, agenda DJs y utilidad real",
    minPlan: "MEDIUM",
  },
  {
    key: "nightclub",
    label: "Discoteca VIP, Taquilla y RRPP",
    shortLabel: "VIP/Taquilla",
    description: "Palcos con consumo mínimo, cover QR consumible y liquidación de promotores",
    minPlan: "NIGHTCLUB",
  },
  {
    key: "printers",
    label: "Impresión Térmica ESC/POS",
    shortLabel: "Impresoras",
    description: "Agente local LAN/USB, tirillas automáticas y apertura de cajón monedero",
    minPlan: "MEDIUM",
  },
  {
    key: "telegram",
    label: "Alertas Antifraude en Telegram",
    shortLabel: "Telegram",
    description: "Notificaciones al instante por faltantes de caja, anulaciones y exoneraciones",
    minPlan: "MEDIUM",
  },
  {
    key: "dian",
    label: "Facturación Electrónica DIAN",
    shortLabel: "DIAN",
    description: "Emisión POS Electrónico y Notas Crédito mediante MATIAS API",
    minPlan: "MEDIUM",
  },
  {
    key: "multiBranch",
    label: "Operación Multi-Sede y HQ",
    shortLabel: "HQ Multi-Sede",
    description: "Sucursales independientes y Consola Nacional HQ consolidada",
    minPlan: "LARGE",
  },
];

export interface BusinessModePreset {
  key: BusinessMode;
  name: string;
  description: string;
  recommendedPlan: PlanType;
  defaultMaxBranches: number;
  defaultMaxDevices: number;
  defaultMaxStations: number;
  features: TenantFeatures;
  seedSummary: string;
}

export const BUSINESS_MODE_PRESETS: Record<BusinessMode, BusinessModePreset> = {
  BAR_LOCAL: {
    key: "BAR_LOCAL",
    name: "Bar / Tomadero",
    description: "Operación ágil de mesas, barra rápida, caja ciega y KDS básico",
    recommendedPlan: "SMALL",
    defaultMaxBranches: 1,
    defaultMaxDevices: 4,
    defaultMaxStations: 1,
    features: { ...PLAN_CATALOG.SMALL.defaults.features },
    seedSummary: "8 mesas, 2 puestos de barra, 1 estación KDS y carta inicial de cervezas/botellas",
  },
  GASTROBAR: {
    key: "GASTROBAR",
    name: "Gastrobar / Pub",
    description: "Doble estación Barra + Cocina, inventario costeado, traslados y Happy Hour",
    recommendedPlan: "MEDIUM",
    defaultMaxBranches: 1,
    defaultMaxDevices: 10,
    defaultMaxStations: 3,
    features: { ...PLAN_CATALOG.MEDIUM.defaults.features },
    seedSummary: "Salón + terraza (10 mesas), Barra + Cocina KDS y carta con snacks/platos costeados",
  },
  NIGHTCLUB: {
    key: "NIGHTCLUB",
    name: "Discoteca / Club VIP",
    description: "Palcos VIP con mínimo, taquilla cover QR, eventos/DJs, RRPP y guarda de botellas",
    recommendedPlan: "NIGHTCLUB",
    defaultMaxBranches: 1,
    defaultMaxDevices: 18,
    defaultMaxStations: 5,
    features: { ...PLAN_CATALOG.NIGHTCLUB.defaults.features },
    seedSummary: "Zona General + Palcos VIP con mínimo, Barra Principal + Barra VIP y carta de botellas/combos",
  },
  FRANCHISE: {
    key: "FRANCHISE",
    name: "Cadena / Franquicia",
    description: "Múltiples sedes por ciudad, consola nacional HQ y operación completa",
    recommendedPlan: "LARGE",
    defaultMaxBranches: 5,
    defaultMaxDevices: 35,
    defaultMaxStations: 10,
    features: { ...PLAN_CATALOG.LARGE.defaults.features },
    seedSummary: "Sede Principal lista con Salón + Palcos VIP, Barra + Cocina, costos e inventario activo",
  },
};

export function resolveTenantFeatures(
  planType: PlanType,
  rawFeatures?: Record<string, unknown> | null,
  options?: { maxBranches?: number; dianEnabled?: boolean },
): TenantFeatures {
  const base: TenantFeatures = {
    ...(PLAN_CATALOG[planType]?.defaults.features ?? PLAN_CATALOG.SMALL.defaults.features),
  };

  if (rawFeatures && typeof rawFeatures === "object") {
    for (const key of TenantFeatureKeys) {
      const val = rawFeatures[key];
      if (typeof val === "boolean") {
        base[key] = val;
      }
    }
  }

  if (options?.dianEnabled === true) {
    base.dian = true;
  }

  const hasExplicitMultiBranch =
    rawFeatures != null &&
    typeof rawFeatures === "object" &&
    typeof rawFeatures.multiBranch === "boolean";
  if ((options?.maxBranches ?? 1) > 1 && !hasExplicitMultiBranch) {
    base.multiBranch = true;
  }

  return base;
}

export function resolveEffectiveMonthlyPriceCop(
  planType: PlanType,
  agreedMonthlyPriceCop?: number | null,
): number {
  if (typeof agreedMonthlyPriceCop === "number" && agreedMonthlyPriceCop > 0) {
    return agreedMonthlyPriceCop;
  }
  return PLAN_CATALOG[planType]?.monthlyPriceCop ?? 0;
}
