import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  Beer,
  BellRing,
  CheckCircle2,
  Flame,
  MapPin,
  Receipt,
  Search,
  Sparkles,
  Utensils,
  Wine,
  X,
} from "lucide-react";
import { formatCop } from "../../lib/utils";
import { Badge } from "../../components/ui/Badge";

interface PublicProduct {
  id: string;
  name: string;
  priceCop: number;
  regularPriceCop?: number;
  promoLabel?: string | null;
  isAvailable: boolean;
  isCombo: boolean;
  isPortion: boolean;
  presentation: string;
}

interface PublicTable {
  number: number;
  name: string;
  zone: string;
}

interface PublicCategory {
  id: string;
  name: string;
  products: PublicProduct[];
}

interface PublicMenuResponse {
  tenant: { name: string; slug: string };
  branch: {
    name: string;
    code: string;
    city: string;
    address: string | null;
    phone: string | null;
  };
  tables?: PublicTable[];
  categories: PublicCategory[];
}

function resolveCategoryVisual(catName: string, prod: PublicProduct) {
  const cat = catName.toLowerCase();
  const name = prod.name.toLowerCase();
  const isBottle = cat.includes("botell") || cat.includes("licor") || name.includes("750ml") || name.includes("litro");
  const isCombo = prod.isCombo || cat.includes("cubet") || cat.includes("combo") || name.includes("cubeta");
  const isBeer = cat.includes("cervez");
  const isShot = prod.isPortion || cat.includes("trago") || cat.includes("coctel") || cat.includes("shot") || name.includes("shot");
  const isFood = cat.includes("snack") || cat.includes("comida") || cat.includes("picada") || name.includes("picada");

  let Icon = Wine;
  if (isCombo || isShot) Icon = isCombo ? Beer : Flame;
  else if (isBeer) Icon = Beer;
  else if (isFood) Icon = Utensils;

  let presentation = prod.presentation;
  if (presentation === "Unidad") {
    if (isCombo) presentation = "Cubeta / Combo";
    else if (isBottle) presentation = "Botella sellada";
    else if (isShot) presentation = "Trago / Shot";
    else if (isFood) presentation = "Porción / Snack";
    else if (isBeer) presentation = "Cerveza fría";
  }

  return { Icon, presentation, isFeatured: isBottle || isCombo };
}

export default function PublicMenuPage() {
  const { tenantSlug, branchCode } = useParams();
  const [searchParams] = useSearchParams();
  const mesaParam = searchParams.get("mesa");

  const [menu, setMenu] = useState<PublicMenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCat, setActiveCat] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [selectedTableNum, setSelectedTableNum] = useState<number | "">(
    mesaParam && Number(mesaParam) > 0 ? Number(mesaParam) : "",
  );
  const [calling, setCalling] = useState(false);
  const [callFeedback, setCallFeedback] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number>(0);

  async function sendCall(kind: "WAITER" | "BILL" | "ICE_GLASSES") {
    const tableNum = Number(selectedTableNum);
    if (!tableNum || tableNum <= 0) {
      setCallFeedback("Selecciona tu número de mesa primero.");
      return;
    }
    if (Date.now() < cooldownUntil) {
      setCallFeedback("Ya enviamos tu aviso. Espera un momento.");
      return;
    }
    setCalling(true);
    setCallFeedback(null);
    try {
      const res = await fetch(
        `/api/public/menu/${encodeURIComponent(tenantSlug ?? "")}/${encodeURIComponent(branchCode ?? "")}/call`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tableNumber: tableNum, kind }),
        },
      );
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        throw new Error(data.message || "No se pudo enviar el aviso");
      }
      setCallFeedback(data.message ?? "¡Aviso enviado al mesero!");
      setCooldownUntil(Date.now() + 25_000);
    } catch (err) {
      setCallFeedback(
        err instanceof Error ? err.message : "Error enviando solicitud",
      );
    } finally {
      setCalling(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadMenu() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/public/menu/${encodeURIComponent(tenantSlug ?? "")}/${encodeURIComponent(branchCode ?? "")}`,
        );
        if (!res.ok) {
          throw new Error("No encontramos la carta digital de este establecimiento.");
        }
        const data = (await res.json()) as PublicMenuResponse;
        if (!cancelled) {
          setMenu(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Error cargando la carta");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadMenu();
    return () => {
      cancelled = true;
    };
  }, [tenantSlug, branchCode]);

  const filteredCategories = useMemo(() => {
    if (!menu) return [];
    const q = search.trim().toLowerCase();
    return menu.categories
      .filter((cat) => activeCat === "ALL" || cat.id === activeCat)
      .map((cat) => ({
        ...cat,
        products: q
          ? cat.products.filter((p) => p.name.toLowerCase().includes(q))
          : cat.products,
      }))
      .filter((cat) => cat.products.length > 0);
  }, [menu, activeCat, search]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#020617] text-slate-100 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto animate-pulse">
            <Wine className="w-5 h-5 text-amber-400" />
          </div>
          <div className="text-sm text-slate-400">Cargando carta digital...</div>
        </div>
      </div>
    );
  }

  if (error || !menu) {
    return (
      <div className="min-h-screen bg-[#020617] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl bg-[#0B1120] border border-slate-800 p-6 text-center space-y-2">
          <Wine className="w-8 h-8 text-amber-400 mx-auto" />
          <h1 className="font-bold text-lg font-display">Carta no disponible</h1>
          <p className="text-sm text-slate-400">
            {error ?? "Verifica el código QR escaneado."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100 pb-14">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_top,rgba(245,158,11,0.12),transparent_70%)]" />
      {/* Header */}
      <header className="sticky top-0 z-20 bg-[#020617]/95 backdrop-blur border-b border-slate-800/80">
        <div className="max-w-2xl mx-auto px-4 py-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-amber-400 font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                Carta Digital Oficial
              </div>
              <h1 className="text-xl sm:text-2xl font-bold font-display text-white">
                {menu.tenant.name}
              </h1>
              <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                <MapPin className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>
                  {menu.branch.name} · {menu.branch.city}
                </span>
              </div>
            </div>
            {mesaParam && (
              <div className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold shrink-0">
                Mesa / Palco #{mesaParam}
              </div>
            )}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cervezas, botellas..."
              className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-[#0B1120] border border-slate-800 text-sm text-white placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-amber-500/40"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                aria-label="Limpiar búsqueda"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveCat("ALL")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition ${
                activeCat === "ALL"
                  ? "bg-amber-500 text-slate-950 border-amber-500"
                  : "bg-[#0B1120] text-slate-300 border-slate-800"
              }`}
            >
              Todo ({menu.categories.reduce((s, c) => s + c.products.length, 0)})
            </button>
            {menu.categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCat(cat.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition ${
                  activeCat === cat.id
                    ? "bg-amber-500 text-slate-950 border-amber-500"
                    : "bg-[#0B1120] text-slate-300 border-slate-800"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Menu body */}
      <main className="relative max-w-2xl mx-auto px-4 pt-5 space-y-6">
        {filteredCategories.length === 0 && (
          <div className="rounded-2xl bg-[#0B1120] border border-slate-800 p-8 text-center text-sm text-slate-400">
            No encontramos productos que coincidan con tu búsqueda.
          </div>
        )}

        {filteredCategories.map((cat) => (
          <section key={cat.id} className="space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-widest text-amber-400 px-1 flex items-center justify-between">
              <span>{cat.name}</span>
              <span className="text-[10px] text-slate-500 font-medium">
                {cat.products.length} {cat.products.length === 1 ? "opción" : "opciones"}
              </span>
            </h2>
            <div className="space-y-2">
              {cat.products.map((prod) => {
                const { Icon, presentation, isFeatured } = resolveCategoryVisual(cat.name, prod);
                return (
                  <div
                    key={prod.id}
                    className={`rounded-2xl p-3.5 flex items-center justify-between gap-3 border transition ${
                      isFeatured
                        ? "bg-gradient-to-r from-[#0B1120] to-amber-500/[0.05] border-amber-500/25"
                        : "bg-[#0B1120] border-slate-800/90"
                    } ${prod.isAvailable ? "" : "opacity-60"}`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                          isFeatured
                            ? "bg-amber-500/15 border-amber-500/35 text-amber-400"
                            : "bg-slate-900 border-slate-800 text-amber-400/90"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-white leading-snug">
                          {prod.name}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-slate-400">
                            {presentation}
                          </span>
                          {prod.promoLabel && prod.isAvailable && (
                            <Badge tone="success">{prod.promoLabel}</Badge>
                          )}
                          {isFeatured && prod.isAvailable && !prod.promoLabel && (
                            <Badge tone="warning">Destacado</Badge>
                          )}
                          {!prod.isAvailable && (
                            <Badge tone="danger">Agotado</Badge>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      {prod.regularPriceCop != null &&
                        prod.regularPriceCop > prod.priceCop && (
                          <div className="text-[11px] text-slate-500 line-through tabular-nums">
                            {formatCop(prod.regularPriceCop)}
                          </div>
                        )}
                      <div className="font-bold text-base tabular-nums whitespace-nowrap text-amber-400">
                        {formatCop(prod.priceCop)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        <footer className="pt-4 pb-28 text-center text-[11px] text-slate-500">
          Precios en pesos colombianos (COP) · Pide directamente con tu mesero o en barra.
        </footer>
      </main>

      {/* Interactive Table Call Bar */}
      {(menu.tables?.length ?? 0) > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-[#020617]/95 backdrop-blur border-t border-slate-800 px-3 py-2.5">
          <div className="max-w-2xl mx-auto space-y-2">
            {callFeedback && (
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{callFeedback}</span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <select
                aria-label="Número de mesa"
                value={selectedTableNum}
                onChange={(e) =>
                  setSelectedTableNum(e.target.value ? Number(e.target.value) : "")
                }
                className="min-h-11 px-2.5 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-semibold text-white outline-none max-w-[130px]"
              >
                <option value="">Tu Mesa...</option>
                {(menu.tables ?? []).map((t) => (
                  <option key={t.number} value={t.number}>
                    {t.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={calling || !selectedTableNum}
                onClick={() => void sendCall("WAITER")}
                className="flex-1 min-h-11 px-2.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                <BellRing className="w-3.5 h-3.5 shrink-0" />
                <span>Mesero</span>
              </button>

              <button
                type="button"
                disabled={calling || !selectedTableNum}
                onClick={() => void sendCall("BILL")}
                className="flex-1 min-h-11 px-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                <Receipt className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span>Cuenta</span>
              </button>

              <button
                type="button"
                disabled={calling || !selectedTableNum}
                onClick={() => void sendCall("ICE_GLASSES")}
                className="min-h-11 px-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-xs flex items-center justify-center gap-1 disabled:opacity-45"
              >
                <span>Hielo</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
