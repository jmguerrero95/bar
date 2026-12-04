import type { ReactNode } from "react";
import { Card } from "../../../components/ui/Card";

export const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm focus:border-amber-500";

export const LABEL_CLASS = "block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5";

export function formatDate(value: string | null): string {
  if (!value) return "Sin vencimiento";
  return new Date(value).toLocaleDateString("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "medium",
  });
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function KpiCard({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: string | number;
}) {
  return (
    <Card className="p-3">
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <span className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400 truncate">
          {label}
        </span>
      </div>
      <div className="text-xl sm:text-2xl font-bold tabular-nums truncate">{value}</div>
    </Card>
  );
}

export function CredentialRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-zinc-500 dark:text-zinc-400">{label}</span>
      <span className="font-mono text-xs font-semibold break-all text-right">
        {value}
      </span>
    </div>
  );
}

export function FeatureSwitch({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-zinc-900 px-3 py-2.5 cursor-pointer">
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
          {description}
        </span>
      </span>
      <span
        className={`relative w-11 h-6 shrink-0 rounded-full transition ${
          checked ? "bg-amber-500" : "bg-slate-300 dark:bg-zinc-700"
        }`}
      >
        <input
          type="checkbox"
          className="sr-only"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </span>
    </label>
  );
}
