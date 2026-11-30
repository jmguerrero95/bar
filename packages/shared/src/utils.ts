export function formatCop(amount: number): string {
  const formatted = new Intl.NumberFormat("es-CO", {
    maximumFractionDigits: 0,
  }).format(amount);
  return `$ ${formatted}`;
}