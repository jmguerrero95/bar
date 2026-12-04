import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { formatCop } from "../../lib/utils";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import { PageLoader } from "../../components/ui/Skeleton";
import api from "../../lib/api";
import { toast } from "sonner";
import {
  Search,
  X,
  Plus,
  FolderPlus,
  Pencil,
  Package,
  MapPin,
} from "lucide-react";
import type { Category, Product, StationOption } from "./components/types";
import { CategoryModalForm } from "./components/CategoryModalForm";
import { ProductModalForm } from "./components/ProductModalForm";
import { StockQuickModal } from "./components/StockQuickModal";
import { BarTransfersTab } from "./components/BarTransfersTab";
import { PriceRulesTab } from "./components/PriceRulesTab";
import { PurchasesTab } from "../reports/components/PurchasesTab";

export default function CatalogPage() {
  const { user, hasFeature } = useAuth();
  const inventoryEnabled = hasFeature("inventory");
  const barTransfersEnabled = hasFeature("barTransfers");
  const happyHourEnabled = hasFeature("happyHour");
  const { isMultiBranch, activeBranch, activeBranchId } = useBranch();
  const navigate = useNavigate();
  const [categories, setCategories] = useState<Category[]>([]);
  const [stations, setStations] = useState<StationOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [activeCat, setActiveCat] = useState<string>("ALL");
  const [showInactive, setShowInactive] = useState(false);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showProductModal, setShowProductModal] = useState(false);
  const [newProductCat, setNewProductCat] = useState<string>("");
  const [stockModalProduct, setStockModalProduct] = useState<Product | null>(null);
  const [activeTab, setActiveTab] = useState<
    "menu" | "purchases" | "bars" | "happyhour"
  >("menu");

  async function fetchCatalog() {
    try {
      const [catRes, stRes] = await Promise.all([
        api.get("/catalog/manage"),
        api.get("/stations").catch(() => ({ data: [] })),
      ]);
      setCategories(catRes.data);
      setStations(((stRes.data ?? []) as StationOption[]).filter((s) => s.isActive !== false));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (user?.role !== "OWNER") {
      setLoading(false);
      return;
    }
    fetchCatalog();
  }, [user?.role, activeBranchId]);

  useSocketEvent("reconnect", () => {
    if (user?.role !== "OWNER") return;
    fetchCatalog();
  });

  const activeCats = categories.filter((c) => c.isActive);
  const totalProducts = categories.reduce((s, c) => s + c.products.length, 0);
  const activeProducts = categories.reduce(
    (s, c) => s + c.products.filter((p) => p.isActive).length,
    0,
  );
  const trackedCount = categories.reduce(
    (s, c) => s + c.products.filter((p) => p.trackInventory).length,
    0,
  );
  const lowStockCount = categories.reduce(
    (s, c) =>
      s +
      c.products.filter((p) => p.trackInventory && p.isActive && p.stock <= p.minStock)
        .length,
    0,
  );

  const filtered = useMemo(() => {
    const list: { cat: Category; prod: Product }[] = [];
    for (const c of categories) {
      if (activeCat !== "ALL" && c.id !== activeCat) continue;
      if (!showInactive && !c.isActive) continue;
      for (const p of c.products) {
        if (!showInactive && !p.isActive) continue;
        if (lowStockOnly && !(p.trackInventory && p.stock <= p.minStock)) continue;
        if (search.trim() && !p.name.toLowerCase().includes(search.trim().toLowerCase())) continue;
        list.push({ cat: c, prod: p });
      }
    }
    return list;
  }, [categories, activeCat, showInactive, lowStockOnly, search]);

  if (user?.role !== "OWNER") {
    return (
      <Card className="max-w-md mx-auto p-8 text-center space-y-3">
        <Package className="w-10 h-10 mx-auto text-zinc-400" />
        <div className="font-semibold">Acceso restringido</div>
        <div className="text-sm text-zinc-500 dark:text-zinc-400">
          Solo el dueño puede administrar el menú.
        </div>
        <Button variant="secondary" onClick={() => navigate("/")}>
          Volver al Salón
        </Button>
      </Card>
    );
  }

  if (loading) {
    return <PageLoader variant="list" />;
  }

  async function toggleProductActive(p: Product) {
    try {
      if (isMultiBranch || !user?.allBranches) {
        const nextLocal = !(p.branchIsActive ?? p.isActive);
        await api.patch(`/catalog/products/${p.id}/branch`, { isActive: nextLocal });
        toast.success(nextLocal ? "Producto activado en esta sede" : "Producto desactivado en esta sede");
      } else {
        await api.patch(`/catalog/products/${p.id}`, { isActive: !p.isActive });
        toast.success(p.isActive ? "Producto desactivado" : "Producto activado");
      }
      fetchCatalog();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function adjustStockQuick(p: Product, delta: number) {
    try {
      await api.patch(`/catalog/products/${p.id}/stock`, {
        stock: Math.max(0, p.stock + delta),
      });
      fetchCatalog();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display">Menú e Inventario</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Administra productos, precios, existencias y facturas de compra con costo real
          </p>
        </div>
        {activeTab === "menu" && (
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setEditingCategory(null);
                setShowCategoryModal(true);
              }}
            >
              <FolderPlus className="w-4 h-4" />
              Categoría
            </Button>
            <Button
              onClick={() => {
                setEditingProduct(null);
                setNewProductCat(categories.find((c) => c.isActive)?.id ?? "");
                setShowProductModal(true);
              }}
            >
              <Plus className="w-4 h-4" />
              Nuevo Producto
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setActiveTab("menu")}
          className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition ${
            activeTab === "menu"
              ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow"
              : "text-zinc-600 dark:text-zinc-400"
          }`}
        >
          Menú y Stock ({totalProducts})
        </button>
        {inventoryEnabled && (
          <>
            {barTransfersEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab("bars")}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition ${
                  activeTab === "bars"
                    ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow"
                    : "text-zinc-600 dark:text-zinc-400"
                }`}
              >
                Barras y Bodega
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab("purchases")}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition ${
                activeTab === "purchases"
                  ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow"
                  : "text-zinc-600 dark:text-zinc-400"
              }`}
            >
              Compras a Proveedor
            </button>
          </>
        )}
        {happyHourEnabled && (
          <button
            type="button"
            onClick={() => setActiveTab("happyhour")}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition ${
              activeTab === "happyhour"
                ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            Happy Hour / Precios
          </button>
        )}
      </div>

      {inventoryEnabled && activeTab === "purchases" ? (
        <Card className="p-4">
          <PurchasesTab branchId={activeBranchId ?? undefined} />
        </Card>
      ) : inventoryEnabled && barTransfersEnabled && activeTab === "bars" ? (
        <Card className="p-4">
          <BarTransfersTab />
        </Card>
      ) : happyHourEnabled && activeTab === "happyhour" ? (
        <Card className="p-4">
          <PriceRulesTab categories={categories} />
        </Card>
      ) : (
        <>

      {/* KPIs */}
      {isMultiBranch && activeBranch && (
        <div className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <MapPin className="w-4 h-4 shrink-0" />
          <span>
            Mostrando inventario, disponibilidad y precios locales para <strong>{activeBranch.name}</strong> ({activeBranch.city}).
          </span>
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Total productos</div>
          <div className="text-xl font-bold tabular-nums">
            {activeProducts} / {totalProducts}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Categorías</div>
          <div className="text-xl font-bold tabular-nums">{activeCats.length}</div>
        </Card>
        <Card className="p-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Con control de stock</div>
          <div className="text-xl font-bold tabular-nums">{trackedCount}</div>
        </Card>
        <Card className="p-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Alertas de inventario</div>
          <div
            className={`text-xl font-bold tabular-nums ${
              lowStockCount > 0 ? "text-amber-600 dark:text-amber-400" : ""
            }`}
          >
            {lowStockCount}
          </div>
        </Card>
      </div>

      {/* Search + filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar producto..."
            className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 outline-none text-sm focus:ring-2 focus:ring-amber-500/30"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400"
              aria-label="Limpiar búsqueda"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <button
            onClick={() => setLowStockOnly((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-medium border transition min-h-10 ${
              lowStockOnly
                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
                : "bg-white text-zinc-600 border-slate-200 dark:bg-[#111827] dark:text-zinc-400 dark:border-slate-800"
            }`}
          >
            Solo stock bajo
          </button>
          <button
            onClick={() => setShowInactive((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-medium border transition min-h-10 ${
              showInactive
                ? "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900"
                : "bg-white text-zinc-600 border-slate-200 dark:bg-[#111827] dark:text-zinc-400 dark:border-slate-800"
            }`}
          >
            Ver inactivos
          </button>
        </div>
      </div>

      {/* Category tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        <button
          onClick={() => setActiveCat("ALL")}
          className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition min-h-9 ${
            activeCat === "ALL"
              ? "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900"
              : "bg-white text-zinc-600 border-slate-200 hover:border-slate-300 dark:bg-[#111827] dark:text-zinc-400 dark:border-slate-800"
          }`}
        >
          Todas ({totalProducts})
        </button>
        {categories.map((c) => (
          <div key={c.id} className="relative flex items-center">
            <button
              onClick={() => setActiveCat(c.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition min-h-9 ${
                activeCat === c.id
                  ? "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900"
                  : "bg-white text-zinc-600 border-slate-200 hover:border-slate-300 dark:bg-[#111827] dark:text-zinc-400 dark:border-slate-800"
              }`}
            >
              {c.name} ({c.products.length})
            </button>
            {activeCat === c.id && (
              <button
                onClick={() => {
                  setEditingCategory(c);
                  setShowCategoryModal(true);
                }}
                className="ml-1 p-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                aria-label={`Editar categoría ${c.name}`}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block">
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-zinc-500 dark:text-zinc-400 uppercase border-b border-slate-200 dark:border-slate-800">
                <th className="text-left py-3 px-4">Producto</th>
                <th className="text-left py-3 px-4">Categoría</th>
                <th className="text-right py-3 px-4">Precio</th>
                <th className="text-center py-3 px-4">Barra (KDS)</th>
                <th className="text-center py-3 px-4">Inventario</th>
                <th className="text-right py-3 px-4">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ cat, prod: p }) => (
                <tr
                  key={p.id}
                  className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-zinc-800/40"
                >
                  <td className="py-3 px-4">
                    <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                      <span>{p.name}</span>
                      {p.isCombo && <Badge tone="info">Combo</Badge>}
                      {p.isPortion && <Badge tone="warning">Trago / Porción</Badge>}
                      {p.trackBottleCount && <Badge tone="neutral">Conteo cierre</Badge>}
                    </div>
                    {(p.costCop ?? 0) > 0 && (
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        Costo: {formatCop(p.costCop ?? 0)}
                      </div>
                    )}
                    {!p.isActive && <Badge tone="neutral">Inactivo</Badge>}
                  </td>
                  <td className="py-3 px-4">
                    <Badge tone="neutral">{cat.name}</Badge>
                  </td>
                  <td className="py-3 px-4 text-right font-bold tabular-nums">
                    <div>{formatCop(p.priceCop)}</div>
                    {p.priceCopOverride != null && (
                      <div className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                        Precio sede (base {formatCop(p.basePriceCop ?? p.priceCop)})
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-center">
                    <Badge tone={p.sendToKds ? "info" : "neutral"}>
                      {p.sendToKds ? "Va a barra" : "Directo"}
                    </Badge>
                  </td>
                  <td className="py-3 px-4 text-center">
                    {!p.trackInventory ? (
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">Sin control</span>
                    ) : (
                      <div className="flex items-center justify-center gap-1">
                        <Badge
                          tone={
                            p.stock <= 0
                              ? "danger"
                              : p.stock <= p.minStock
                                ? "warning"
                                : "success"
                          }
                        >
                          {p.stock <= 0
                            ? "Agotado"
                            : p.stock <= p.minStock
                              ? `Bajo (${p.stock})`
                              : `${p.stock} uds`}
                        </Badge>
                        <button
                          onClick={() => adjustStockQuick(p, -1)}
                          className="w-7 h-7 rounded bg-slate-100 dark:bg-zinc-800 text-xs hover:bg-slate-200 dark:hover:bg-zinc-700"
                          aria-label={`Restar 1 a ${p.name}`}
                        >
                          −
                        </button>
                        <button
                          onClick={() => adjustStockQuick(p, 1)}
                          className="w-7 h-7 rounded bg-slate-100 dark:bg-zinc-800 text-xs hover:bg-slate-200 dark:hover:bg-zinc-700"
                          aria-label={`Sumar 1 a ${p.name}`}
                        >
                          +
                        </button>
                        <button
                          onClick={() => setStockModalProduct(p)}
                          className="text-xs text-amber-600 dark:text-amber-400 hover:underline ml-1"
                        >
                          Ajustar
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => toggleProductActive(p)}
                        className={`relative w-10 h-5 rounded-full transition ${
                          (isMultiBranch ? (p.branchIsActive ?? p.isActive) : p.isActive) ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"
                        }`}
                        aria-label={(isMultiBranch ? (p.branchIsActive ?? p.isActive) : p.isActive) ? `Desactivar ${p.name}` : `Activar ${p.name}`}
                      >
                        <span
                          className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${
                            (isMultiBranch ? (p.branchIsActive ?? p.isActive) : p.isActive) ? "left-5" : "left-0.5"
                          }`}
                        />
                      </button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditingProduct(p);
                          setShowProductModal(true);
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center text-zinc-500 dark:text-zinc-400 text-sm"
                  >
                    Sin productos
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {filtered.map(({ cat, prod: p }) => (
          <Card key={p.id} className="p-4 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold">{p.name}</div>
                <Badge tone="neutral">{cat.name}</Badge>
              </div>
              <div className="text-right">
                <div className="font-bold tabular-nums">{formatCop(p.priceCop)}</div>
                <Badge tone={p.sendToKds ? "info" : "neutral"}>
                  {p.sendToKds ? "Va a barra" : "Directo"}
                </Badge>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              {!p.trackInventory ? (
                <span className="text-xs text-zinc-500 dark:text-zinc-400">Sin control</span>
              ) : (
                <Badge
                  tone={
                    p.stock <= 0 ? "danger" : p.stock <= p.minStock ? "warning" : "success"
                  }
                >
                  {p.stock <= 0
                    ? "Agotado"
                    : p.stock <= p.minStock
                      ? `Bajo (${p.stock})`
                      : `${p.stock} uds`}
                </Badge>
              )}
              <div className="flex items-center gap-2">
                {p.trackInventory && (
                  <>
                    <button
                      onClick={() => adjustStockQuick(p, -1)}
                      className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-zinc-800 text-sm font-bold flex items-center justify-center"
                      aria-label={`Restar 1 a ${p.name}`}
                    >
                      −
                    </button>
                    <button
                      onClick={() => adjustStockQuick(p, 1)}
                      className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-zinc-800 text-sm font-bold flex items-center justify-center"
                      aria-label={`Sumar 1 a ${p.name}`}
                    >
                      +
                    </button>
                    <button
                      onClick={() => setStockModalProduct(p)}
                      className="min-h-11 px-2 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      Ajustar
                    </button>
                  </>
                )}
                {(() => {
                  const rowActive = isMultiBranch ? (p.branchIsActive ?? p.isActive) : p.isActive;
                  return (
                    <button
                      type="button"
                      onClick={() => toggleProductActive(p)}
                      className={`relative w-12 h-7 rounded-full transition shrink-0 ${
                        rowActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"
                      }`}
                      aria-label={rowActive ? `Desactivar ${p.name}` : `Activar ${p.name}`}
                    >
                      <span
                        className={`absolute top-1 w-5 h-5 rounded-full bg-white transition ${
                          rowActive ? "left-6" : "left-1"
                        }`}
                      />
                    </button>
                  );
                })()}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditingProduct(p);
                    setShowProductModal(true);
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && (
          <div className="text-center text-zinc-500 dark:text-zinc-400 py-8 text-sm">
            Sin productos
          </div>
        )}
      </div>

      <Modal
        open={showCategoryModal}
        onClose={() => setShowCategoryModal(false)}
        title={editingCategory ? "Editar categoría" : "Nueva categoría"}
      >
        <CategoryModalForm
          category={editingCategory}
          onClose={() => setShowCategoryModal(false)}
          onDone={() => {
            setShowCategoryModal(false);
            fetchCatalog();
          }}
        />
      </Modal>

      <Modal
        open={showProductModal}
        onClose={() => setShowProductModal(false)}
        title={editingProduct ? "Editar producto" : "Nuevo producto"}
      >
        <ProductModalForm
          product={editingProduct}
          categories={categories.filter((c) => c.isActive)}
          stations={stations}
          allProducts={categories.flatMap((c) => c.products)}
          defaultCategoryId={newProductCat}
          onClose={() => setShowProductModal(false)}
          onDone={() => {
            setShowProductModal(false);
            fetchCatalog();
          }}
        />
      </Modal>

      <StockQuickModal
        product={stockModalProduct}
        onClose={() => setStockModalProduct(null)}
        onDone={() => {
          setStockModalProduct(null);
          fetchCatalog();
        }}
      />
        </>
      )}
    </div>
  );
}
