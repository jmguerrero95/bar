import * as React from "react";
import { cn } from "../../lib/utils";

export function Modal({
  open,
  onClose,
  title,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className={cn("bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-md p-5 space-y-4", className)}>
        {title && <h2 className="text-lg font-semibold">{title}</h2>}
        {children}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 text-zinc-500 hover:text-zinc-300"
          aria-label="Cerrar"
        >
          ✕
        </button>
      </div>
    </div>
  );
}