import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCop(amount: number): string {
  return `$ ${amount.toLocaleString("es-CO", { maximumFractionDigits: 0 })}`;
}

export function formatItemsCount(n: number): string {
  return n === 1 ? "1 ítem" : `${n} ítems`;
}

export function formatElapsed(isoDate: string | null): string {
  if (!isoDate) return "";
  const diff = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (h > 0) return `${h}h ${m.toString().padStart(2, "0")}m`;
  return `${m}m`;
}