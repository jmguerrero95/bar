import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useSocketEvent } from "../../lib/socket";
import { formatCop } from "../../lib/utils";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import api from "../../lib/api";
import { toast } from "sonner";
import {
  Search,
  X,
  Plus,
  FolderPlus,
  Pencil,
  Package,
} from "lucide-react";

interface Product {
  id: string;
  name: string;
  priceCop: number;
  trackInventory: boolean;
  stock: number;
  minStock: number;
  sendToKds: boolean;
  isActive: boolean;
  categoryId: string;
}

interface Category {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  products: Product[];
}

export default function CatalogPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [categories, setCategories] = useState<Category[]>([]);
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
  const [stockDraft, setStockDraft] = useState("");

  async function fetchCatalog() {
    try {
      const res = await api.get("/catalog/manage");
      setCategories(res.data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  useEffect(() => {
    if (user?.role !== "OWNER") return;
    fetchCatalog();
  }, [user?.role]);

  useSocketEvent("reconnect", () => {
    if (user?.role !== "OWNER") return;
    fetchCatalog();
  });

  const activeCats = categories.filter((c) => c.isActive);
  const totalProducts = categories.reduce((s, c) => s + c.products.length, 0);
  const activeProducts = categories.reduce((s, c) => s + c.products.filter((p) => p.isActive).length, 0);
  const trackedCount = categories.reduce((s, c) => s + c.products.filter((p) => p.trackInventory).length, 0);
  const lowStockCount = categories.reduce(
    (s, c) => s + c.products.filter((p) => p.trackInventory && p.isActive && p.stock <= p.minStock).length,
    0,
  );

  const filtered = useMemo(() => {
    let list: { cat: Category; prod: Product }[] = [];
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

  async function toggleProductActive(p: Product) {
    try {
      await api.patch(`/catalog/products/${p.id}`, { isActive: !p.isActive });
      toast.success(p.isActive ? "Producto desactivado" : "Producto activado");
      fetchCatalog();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function adjustStockQuick(p: Product, delta: number) {
    try {
      await api.patch(`/catalog/products/${p.id}/stock`, { stock: Math.max(0, p.stock + delta) });
      fetchCatalog();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function saveStock() {
    if (!stockModalProduct) return;
    try {
      await api.patch(`/catalog/products/${stockModalProduct.id}/stock`, { stock: Number(stockDraft) });
      toast.success("Stock actualizado");
      setStockModalProduct(null);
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
            Administra categorías, precios de venta y existencias en tiempo real
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => { setEditingCategory(null); setShowCategoryModal(true); }}>
            <FolderPlus className="w-4 h-4" />
            Categoría
          </Button>
          <Button onClick={() => { setEditingProduct(null); setNewProductCat(categories.find((c) => c.isActive)?.id ?? ""); setShowProductModal(true); }}>
            <Plus className="w-4 h-4" />
            Nuevo Producto
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Total productos</div>
          <div className="text-xl font-bold tabular-nums">{activeProducts} / {totalProducts}</div>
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
          <div className={`text-xl font-bold tabular-nums ${lowStockCount > 0 ? "text-amber-600 dark:text-amber-400" : ""}`}>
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
            <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <button
            onClick={() => setLowStockOnly((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-medium border transition ${
              lowStockOnly
                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
                : "bg-white text-zinc-600 border-slate-200 dark:bg-[#111827] dark:text-zinc-400 dark:border-slate-800"
            }`}
          >
            Solo stock bajo
          </button>
          <button
            onClick={() => setShowInactive((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-medium border transition ${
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
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          onClick={() => setActiveCat("ALL")}
          className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition ${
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
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition ${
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
                className="ml-1 p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                <Pencil className="w-3 h-3" />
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
                <tr key={p.id} className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                  <td className="py-3 px-4">
                    <div className="font-semibold">{p.name}</div>
                    {!p.isActive && <Badge tone="neutral">Inactivo</Badge>}
                  </td>
                  <td className="py-3 px-4">
                    <Badge tone="neutral">{cat.name}</Badge>
                  </td>
                  <td className="py-3 px-4 text-right font-bold tabular-nums">{formatCop(p.priceCop)}</td>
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
                        <Badge tone={p.stock <= 0 ? "danger" : p.stock <= p.minStock ? "warning" : "success"}>
                          {p.stock <= 0 ? "Agotado" : p.stock <= p.minStock ? `Bajo (${p.stock})` : `${p.stock} uds`}
                        </Badge>
                        <button
                          onClick={() => adjustStockQuick(p, -1)}
                          className="w-6 h-6 rounded bg-slate-100 dark:bg-zinc-800 text-xs"
                        >
                          −
                        </button>
                        <button
                          onClick={() => adjustStockQuick(p, 1)}
                          className="w-6 h-6 rounded bg-slate-100 dark:bg-zinc-800 text-xs"
                        >
                          +
                        </button>
                        <button
                          onClick={() => {
                            setStockModalProduct(p);
                            setStockDraft(String(p.stock));
                          }}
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
                        className={`relative w-10 h-5 rounded-full transition ${p.isActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"}`}
                      >
                        <span
                          className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${p.isActive ? "left-5" : "left-0.5"}`}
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
                  <td colSpan={6} className="py-8 text-center text-zinc-500 dark:text-zinc-400 text-sm">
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
                <Badge tone={p.sendToKds ? "info" : "neutral"}>{p.sendToKds ? "Va a barra" : "Directo"}</Badge>
              </div>
            </div>
            <div className="flex items-center justify-between">
              {!p.trackInventory ? (
                <span className="text-xs text-zinc-500 dark:text-zinc-400">Sin control</span>
              ) : (
                <Badge tone={p.stock <= 0 ? "danger" : p.stock <= p.minStock ? "warning" : "success"}>
                  {p.stock <= 0 ? "Agotado" : p.stock <= p.minStock ? `Bajo (${p.stock})` : `${p.stock} uds`}
                </Badge>
              )}
              <div className="flex items-center gap-2">
                {p.trackInventory && (
                  <>
                    <button onClick={() => adjustStockQuick(p, -1)} className="w-7 h-7 rounded bg-slate-100 dark:bg-zinc-800 text-xs">−</button>
                    <button onClick={() => adjustStockQuick(p, 1)} className="w-7 h-7 rounded bg-slate-100 dark:bg-zinc-800 text-xs">+</button>
                    <button
                      onClick={() => { setStockModalProduct(p); setStockDraft(String(p.stock)); }}
                      className="text-xs text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      Ajustar
                    </button>
                  </>
                )}
                <button
                  onClick={() => toggleProductActive(p)}
                  className={`relative w-10 h-5 rounded-full transition ${p.isActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"}`}
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${p.isActive ? "left-5" : "left-0.5"}`} />
                </button>
                <Button variant="secondary" size="sm" onClick={() => { setEditingProduct(p); setShowProductModal(true); }}>
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && (
          <div className="text-center text-zinc-500 dark:text-zinc-400 py-8 text-sm">Sin productos</div>
        )}
      </div>

      {/* Category Modal */}
      <Modal open={showCategoryModal} onClose={() => setShowCategoryModal(false)} title={editingCategory ? "Editar categoría" : "Nueva categoría"}>
        <CategoryModalForm
          category={editingCategory}
          onClose={() => setShowCategoryModal(false)}
          onDone={() => {
            setShowCategoryModal(false);
            fetchCatalog();
          }}
        />
      </Modal>

      {/* Product Modal */}
      <Modal open={showProductModal} onClose={() => setShowProductModal(false)} title={editingProduct ? "Editar producto" : "Nuevo producto"}>
        <ProductModalForm
          product={editingProduct}
          categories={categories.filter((c) => c.isActive)}
          defaultCategoryId={newProductCat}
          onClose={() => setShowProductModal(false)}
          onDone={() => {
            setShowProductModal(false);
            fetchCatalog();
          }}
        />
      </Modal>

      {/* Stock Quick Modal */}
      <Modal open={!!stockModalProduct} onClose={() => setStockModalProduct(null)} title="Ajustar stock">
        {stockModalProduct && (
          <div className="space-y-3">
            <div className="text-sm font-medium">{stockModalProduct.name}</div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              Stock actual: {stockModalProduct.stock} → Nuevo: {stockDraft}
            </div>
            <div className="flex flex-wrap gap-2">
              {[6, 12, 24, 30].map((n) => (
                <button
                  key={n}
                  onClick={() => {
                    const base =
                      stockDraft.trim() === ""
                        ? stockModalProduct.stock
                        : Number(stockDraft);
                    setStockDraft(
                      String(
                        (Number.isFinite(base) ? base : stockModalProduct.stock) + n,
                      ),
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700"
                >
                  +{n}
                </button>
              ))}
              <button
                onClick={() => setStockDraft(String(stockModalProduct.stock))}
                className="px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700"
              >
                Reset
              </button>
            </div>
            <input
              type="number"
              value={stockDraft}
              onChange={(e) => setStockDraft(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setStockModalProduct(null)} className="flex-1">
                Cancelar
              </Button>
              <Button onClick={saveStock} className="flex-1">
                Guardar
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function CategoryModalForm({
  category,
  onClose,
  onDone,
}: {
  category: Category | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [sortOrder, setSortOrder] = useState(String(category?.sortOrder ?? 0));
  const [isActive, setIsActive] = useState(category?.isActive ?? true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!name.trim()) {
      setError("Nombre requerido");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (category) {
        await api.patch(`/catalog/categories/${category.id}`, {
          name: name.trim(),
          sortOrder: Number(sortOrder) || 0,
          isActive,
        });
      } else {
        await api.post("/catalog/categories", {
          name: name.trim(),
          sortOrder: Number(sortOrder) || 0,
        });
      }
      toast.success("Categoría guardada");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <div className="text-sm text-rose-500">{error}</div>}
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Nombre de la categoría</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ej. Cervezas, Botellas, Cocteles"
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Orden de visualización</label>
        <input
          type="number"
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
        />
      </div>
      {category && (
        <div className="flex items-center justify-between">
          <span className="text-sm">Categoría activa</span>
          <button
            onClick={() => setIsActive((v) => !v)}
            className={`relative w-10 h-5 rounded-full transition ${isActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"}`}
          >
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${isActive ? "left-5" : "left-0.5"}`} />
          </button>
        </div>
      )}
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onClose} className="flex-1">
          Cancelar
        </Button>
        <Button onClick={submit} disabled={loading} className="flex-1">
          {loading ? "..." : "Guardar"}
        </Button>
      </div>
    </div>
  );
}

function ProductModalForm({
  product,
  categories,
  defaultCategoryId,
  onClose,
  onDone,
}: {
  product: Product | null;
  categories: Category[];
  defaultCategoryId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? defaultCategoryId);
  const [price, setPrice] = useState(String(product?.priceCop ?? 0));
  const [sendToKds, setSendToKds] = useState(product?.sendToKds ?? true);
  const [trackInventory, setTrackInventory] = useState(product?.trackInventory ?? true);
  const [stock, setStock] = useState(String(product?.stock ?? 0));
  const [minStock, setMinStock] = useState(String(product?.minStock ?? 5));
  const [isActive, setIsActive] = useState(product?.isActive ?? true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!name.trim()) {
      setError("Nombre requerido");
      return;
    }
    if (!categoryId) {
      setError("Selecciona una categoría");
      return;
    }
    const priceN = Number(price);
    if (!Number.isInteger(priceN) || priceN < 0) {
      setError("Precio inválido");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        categoryId,
        name: name.trim(),
        priceCop: priceN,
        sendToKds,
        trackInventory,
      };
      if (trackInventory) {
        payload.stock = Number(stock) || 0;
        payload.minStock = Number(minStock) || 0;
      }
      if (product) {
        payload.isActive = isActive;
        await api.patch(`/catalog/products/${product.id}`, payload);
      } else {
        await api.post("/catalog/products", payload);
      }
      toast.success("Producto guardado");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <div className="text-sm text-rose-500">{error}</div>}
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Nombre del producto</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ej. Poker, Corona, Cubeta x6"
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Categoría</label>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
        >
          <option value="">Selecciona</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Precio en COP</label>
        <input
          type="number"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
        />
        <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          Vista previa: {formatCop(Number(price) || 0)}
        </div>
      </div>

      <div className="space-y-2">
        <ToggleCard
          label="Enviar a pantalla de barra (KDS)"
          description="Al pedirlo en mesa, aparecerá automáticamente en la pantalla del bartender."
          value={sendToKds}
          onChange={setSendToKds}
        />
        <ToggleCard
          label="Controlar inventario por unidad"
          description="Descuenta 1 a 1 automáticamente al enviar rondas (ideal para cervezas, botellas y cubetas)."
          value={trackInventory}
          onChange={setTrackInventory}
        />
      </div>

      {trackInventory && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Stock actual</label>
            <input
              type="number"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Alerta de stock mínimo</label>
            <input
              type="number"
              value={minStock}
              onChange={(e) => setMinStock(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
          </div>
        </div>
      )}

      {product && (
        <div className="flex items-center justify-between">
          <span className="text-sm">Producto disponible en menú</span>
          <button
            onClick={() => setIsActive((v) => !v)}
            className={`relative w-10 h-5 rounded-full transition ${isActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"}`}
          >
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${isActive ? "left-5" : "left-0.5"}`} />
          </button>
        </div>
      )}

      <div className="flex gap-2">
        <Button variant="secondary" onClick={onClose} className="flex-1">
          Cancelar
        </Button>
        <Button onClick={submit} disabled={loading} className="flex-1">
          {loading ? "..." : "Guardar"}
        </Button>
      </div>
    </div>
  );
}

function ToggleCard({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={`w-full text-left p-3 rounded-xl border transition ${
        value
          ? "border-amber-500/40 bg-amber-500/5"
          : "border-slate-200 dark:border-zinc-700 hover:border-slate-300 dark:hover:border-zinc-600"
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="pr-3">
          <div className="text-sm font-medium">{label}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{description}</div>
        </div>
        <div className={`relative w-10 h-5 rounded-full transition shrink-0 ${value ? "bg-amber-500" : "bg-slate-300 dark:bg-zinc-700"}`}>
          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${value ? "left-5" : "left-0.5"}`} />
        </div>
      </div>
    </button>
  );
}