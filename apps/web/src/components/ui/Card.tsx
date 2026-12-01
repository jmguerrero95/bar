import * as React from "react";
import { cn } from "../../lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("bg-zinc-900 border border-zinc-800/80 rounded-2xl", className)}
      {...props}
    />
  );
}