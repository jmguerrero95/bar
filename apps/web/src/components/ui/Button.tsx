import * as React from "react";
import { cn } from "../../lib/utils";

export function Button({
  className,
  variant = "primary",
  size = "md",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}) {
  const base = "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition active:scale-[0.98] disabled:opacity-55 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40";
  const variants = {
    primary: "bg-amber-500 text-slate-950 hover:bg-amber-400 font-semibold shadow-sm",
    secondary: "bg-slate-200/90 text-slate-900 hover:bg-slate-300 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700",
    outline: "border border-slate-300 text-slate-800 hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800",
    ghost: "text-slate-700 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800",
    danger: "bg-rose-600 text-white hover:bg-rose-500",
  };
  const sizes = {
    sm: "px-3 py-2 text-sm min-h-10",
    md: "px-4 py-2.5 text-sm min-h-11",
    lg: "px-5 py-3 text-base min-h-12",
  };
  return <button className={cn(base, variants[variant], sizes[size], className)} {...props} />;
}