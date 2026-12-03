import { useCallback, useEffect, useState } from "react";
import { PackagePlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { formatCop } from "../../../lib/utils";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";

interface StandardProductOption {
  id: string;
  name: string;
  costCop?: number;
  stock: number;
  isCombo?: boolean;
  isPortion?: boolean;
  isActive: boolean;
}

interface PurchaseRow {
  id: string;
  supplierName: string;
  invoiceNumber: string | null;
  totalCop: number;
  purchasedAt: string;
  user?: { id: string; name: string } | null;
  items: {
    id: string;
    quantity: number;
    unitCostCop: number;
    totalCostCop: number;
    product: { id: string; name: string; costCop: number };
  }[];
}

interface DraftLine {
  productId: string;
  quantity: string;
  unitCostCop: string;
}

export function PurchasesTab({ branchId }: { branchId?: string }) {
  const [products, setProducts] = useState<StandardProductOption[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [supplierName, setSupplierName] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([
    { productId: "", quantity: "12", unitCostCop: "" },
  ]);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const headers = branchId && branchId !== "ALL" ? { "X-Branch-Id": branchId } : undefined;
      const [catRes, purRes] = await Promise.all([
        api.get("/catalog", headers ? { headers } : undefined),
        api.get("/purchases", headers ? { headers } : undefined),
      ]);
      const allProds: StandardProductOption[] = [];
      for (const cat of (catRes.data ?? []) as { products: StandardProductOption[] }[]) {
        for (const p of cat.products) {
          if (!p.isCombo && !p.isPortion) allProds.push(p);
        }
      }
      setProducts(allProds);
      setPurchases((purRes.data ?? []) as PurchaseRow[]);
      setLines((prev) =>
        prev.map((row) =>
          !row.productId && allProds[0]
            ? {
                ...row,
                productId: allProds[0].id,
                unitCostCop: row.unitCostCop || String(allProds[0].costCop ?? 0),
              }
            : row,
        ),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando compras");
    } finally {
      setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const draftTotalCop = lines.reduce((sum, l) => {
    const qty = Math.max(0, Math.trunc(Number(l.quantity) || 0));
    const cost = Math.max(0, Math.trunc(Number(l.unitCostCop) || 0));
    return sum + qty * cost;
  }, 0);

  async function submitPurchase(e: React.FormEvent) {
    e.preventDefault();
    if (supplierName.trim().length < 2) {
      toast.error("Ingresa el nombre del proveedor");
      return;
    }
    const validItems = lines
      .filter((l) => l.productId && (Number(l.quantity) || 0) > 0)
      .map((l) => ({
        productId: l.productId,
        quantity: Math.trunc(Number(l.quantity) || 1),
        unitCostCop: Math.max(0, Math.trunc(Number(l.unitCostCop) || 0)),
      }));
    if (validItems.length === 0) {
      toast.error("Agrega al menos un producto válido");
      return;
    }

    setSaving(true);
    try {
      const headers = branchId && branchId !== "ALL" ? { "X-Branch-Id": branchId } : undefined;
      await api.post(
        "/purchases",
        {
          supplierName: supplierName.trim(),
          invoiceNumber: invoiceNumber.trim() || null,
          notes: notes.trim() || null,
          items: validItems,
        },
        headers ? { headers } : undefined,
      );
      toast.success("Factura de compra registrada y costo promedio actualizado");
      setSupplierName("");
      setInvoiceNumber("");
      setNotes("");
      setLines([
        {
          productId: products[0]?.id ?? "",
          quantity: "12",
          unitCostCop: String(products[0]?.costCop ?? 0),
        },
      ]);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error registrando compra");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <Card className="lg:col-span-5 p-4 space-y-3">
        <div className="flex items-center gap-2 font-semibold">
          <PackagePlus className="w-4 h-4 text-amber-500" />
          Registrar Factura de Compra
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Suma inventario a la sede y recalcula automáticamente el costo promedio ponderado de cada botella o producto.
        </p>

        <form onSubmit={submitPurchase} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Proveedor *
              </label>
              <input
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Ej. Dislicores, Bavaria"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Nº Factura
              </label>
              <input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="Ej. FE-9021"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Productos ingresados
            </div>
            {lines.map((row, idx) => (
              <div key={idx} className="flex flex-wrap sm:flex-nowrap gap-1.5 items-center">
                <select
                  value={row.productId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const found = products.find((p) => p.id === nextId);
                    const next = [...lines];
                    next[idx] = {
                      ...next[idx],
                      productId: nextId,
                      unitCostCop: String(found?.costCop ?? 0),
                    };
                    setLines(next);
                  }}
                  className="flex-1 min-w-[140px] px-2 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs outline-none"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  placeholder="Cant."
                  value={row.quantity}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx] = { ...next[idx], quantity: e.target.value };
                    setLines(next);
                  }}
                  className="w-20 px-2 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs tabular-nums outline-none"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Costo c/u"
                  value={row.unitCostCop}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx] = { ...next[idx], unitCostCop: e.target.value };
                    setLines(next);
                  }}
                  className="w-28 px-2 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs tabular-nums outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) =>
                      prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev,
                    )
                  }
                  className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded shrink-0"
                  aria-label="Eliminar línea"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  {
                    productId: products[0]?.id ?? "",
                    quantity: "6",
                    unitCostCop: String(products[0]?.costCop ?? 0),
                  },
                ])
              }
              className="w-full"
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar producto
            </Button>
          </div>

          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notas (ej. Pago de contado / crédito)"
            className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-xs"
          />

          <div className="flex items-center justify-between text-sm pt-2 border-t border-slate-200 dark:border-zinc-800">
            <span className="text-zinc-500 dark:text-zinc-400">Total factura</span>
            <span className="font-bold tabular-nums">{formatCop(draftTotalCop)}</span>
          </div>

          <Button type="submit" disabled={saving || products.length === 0} className="w-full">
            {saving ? "Registrando..." : "Registrar Compra"}
          </Button>
        </form>
      </Card>

      <Card className="lg:col-span-7 p-4 space-y-3">
        <div className="font-semibold">Historial de Compras a Proveedores</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
                <th className="text-left py-2 pr-2">Fecha</th>
                <th className="text-left py-2 px-2">Proveedor</th>
                <th className="text-left py-2 px-2">Productos</th>
                <th className="text-right py-2 pl-2">Total</th>
              </tr>
            </thead>
            <tbody>
              {!loading && purchases.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-zinc-500 dark:text-zinc-400">
                    Sin facturas de compra registradas
                  </td>
                </tr>
              )}
              {purchases.map((p) => (
                <tr
                  key={p.id}
                  className="border-b border-slate-100 dark:border-slate-800 last:border-0"
                >
                  <td className="py-2.5 pr-2 text-xs tabular-nums whitespace-nowrap">
                    {new Date(p.purchasedAt).toLocaleDateString("es-CO", {
                      timeZone: "America/Bogota",
                    })}
                  </td>
                  <td className="py-2.5 px-2">
                    <div className="font-medium text-xs">{p.supplierName}</div>
                    {p.invoiceNumber && (
                      <div className="text-[11px] text-zinc-500">Fact. {p.invoiceNumber}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-xs text-zinc-600 dark:text-zinc-300">
                    {p.items.map((it) => `${it.quantity}x ${it.product.name}`).join(", ")}
                  </td>
                  <td className="py-2.5 pl-2 text-right font-bold tabular-nums whitespace-nowrap">
                    {formatCop(p.totalCop)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
