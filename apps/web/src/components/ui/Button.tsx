import * as React from "react";
import { cn } from "../../lib/utils";

export function Button({
  className,
  variant = "primary",
  size = "md",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
}) {
  const base = "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none";
  const variants = {
    primary: "bg-zinc-100 text-zinc-900 hover:bg-zinc-200",
    secondary: "bg-zinc-800 text-zinc-100 hover:bg-zinc-700 border border-zinc-700",
    danger: "bg-red-600/90 text-white hover:bg-red-500",
    ghost: "text-zinc-300 hover:bg-zinc-800",
  };
  const sizes = {
    sm: "px-3 py-1.5 text-sm min-h-8",
    md: "px-4 py-2 text-sm min-h-10",
    lg: "px-5 py-3 text-base min-h-12",
  };
  return <button className={cn(base, variants[variant], sizes[size], className)} {...props} />;
}