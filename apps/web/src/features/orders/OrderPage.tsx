import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import VoidModal from "./VoidModal";
import PaymentModal from "./PaymentModal";
import PreCheckModal from "./PreCheckModal";
import MoveTableModal from "./MoveTableModal";
import MergeTableModal from "./MergeTableModal";
import { useSocket } from "../../hooks/useSocket";
import api from "../../lib/api";

interface OrderItem {
  id: string;
  productId: string;
  productName?: string;
  quantity: number;
  unitPriceCop: number;
  totalPriceCop: number;
  notes: string | null;
  status: string;
  roundNumber: number;
  product?: { name: string; sendToKds: boolean };
}

interface Order {
  id: string;
  orderNumber: number;
  type: string;
  tableId: string | null;
  tableName?: string;
  status: string;
  totalCop: number;
  paidCop: number;
  items: OrderItem[];
}

interface Product {
  id: string;
  name: string;
  priceCop: number;
  categoryId: string;
}

interface Category {
  id: string;
  name: string;
  products: Product[];
}

export default function OrderPage() {
  const { id } = useParams();
  const { token } = useAuth();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [catalog, setCatalog] = useState<Category[]>([]);
  const [activeCat, setActiveCat] = useState<string>("");
  const [pending, setPending] = useState<Record<string, { product: Product; qty: number; notes: string }>>({});
  const [submitting, setSubmitting] = useState(false);
  const [showVoid, setShowVoid] = useState<string | null>(null);
  const [showPay, setShowPay] = useState(false);
  const [showMove, setShowMove] = useState(false);
  const [showMerge, setShowMerge] = useState(false);
  const [showPreCheck, setShowPreCheck] = useState(false);

  async function fetchOrder() {
    try {
      const res = await api.get(`/orders/${id}`);
      const o = res.data;
      // attach product names
      if (o.items) {
        o.items = o.items.map((it: OrderItem) => ({
          ...it,
          productName: it.product?.name ?? it.productName,
        }));
      }
      setOrder(o);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error");
    }
  }

  async function fetchCatalog() {
    try {
      const res = await api.get("/catalog");
      setCatalog(res.data);
      if (res.data.length) setActiveCat(res.data[0].id);
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    fetchOrder();
    fetchCatalog();
  }, [id]);

  useSocket(token, (event) => {
    if (event === "order:updated" || event === "reconnect") fetchOrder();
  });

  function addPending(p: Product) {
    setPending((prev) => {
      const cur = prev[p.id];
      return {
        ...prev,
        [p.id]: { product: p, qty: (cur?.qty ?? 0) + 1, notes: cur?.notes ?? "" },
      };
    });
  }

  function setPendingQty(pid: string, qty: number) {
    setPending((prev) => {
      if (qty <= 0) {
        const copy = { ...prev };
        delete copy[pid];
        return copy;
      }
      return { ...prev, [pid]: { ...prev[pid], qty } };
    });
  }

  async function submitRound() {
    const items = Object.values(pending).map((p) => ({
      productId: p.product.id,
      quantity: p.qty,
      notes: p.notes || undefined,
    }));
    if (items.length === 0) return;
    setSubmitting(true);
    try {
      await api.post(`/orders/${id}/items`, { items });
      setPending({});
      await fetchOrder();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  if (!order) return <div className="p-4">Cargando comanda...</div>;

  const pendingList = Object.values(pending);
  const activeCatObj = catalog.find((c) => c.id === activeCat);

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">
          Comanda #{order.orderNumber} {order.tableId ? "" : "(Barra)"}
        </h1>
        <button onClick={() => navigate("/")} className="text-sm text-slate-400">
          ← Mesas
        </button>
      </div>

      {/* Items */}
      <div className="bg-slate-900 rounded-xl p-3 space-y-2">
        <h2 className="font-semibold">Items</h2>
        {order.items.length === 0 && (
          <p className="text-slate-500 text-sm">Sin items aún.</p>
        )}
        {order.items.map((it) => (
          <div
            key={it.id}
            className={`flex items-center justify-between py-2 border-b border-slate-800 last:border-0 ${
              it.status === "VOIDED" ? "opacity-40 line-through" : ""
            }`}
          >
            <div className="flex-1">
              <div className="text-sm font-medium">
                {it.quantity}× {it.productName ?? it.product?.name}
              </div>
              {it.notes && <div className="text-xs text-slate-400">{it.notes}</div>}
              <div className="text-xs text-slate-500">
                R{it.roundNumber} · {it.status}
              </div>
            </div>
            <div className="text-sm font-semibold">
              ${it.totalPriceCop.toLocaleString("es-CO")}
            </div>
            {it.status !== "VOIDED" && order.status === "OPEN" && (
              <button
                onClick={() => setShowVoid(it.id)}
                className="ml-2 text-xs text-red-400 min-h-8 px-2"
              >
                Anular
              </button>
            )}
          </div>
        ))}
        <div className="flex justify-between pt-2 font-bold">
          <span>Total</span>
          <span>${order.totalCop.toLocaleString("es-CO")}</span>
        </div>
        <div className="text-xs text-slate-400">
          Pagado: ${order.paidCop.toLocaleString("es-CO")}
        </div>
      </div>

      {order.status === "OPEN" && (
        <>
          {/* Catalog */}
          <div className="bg-slate-900 rounded-xl p-3">
            <div className="flex gap-2 overflow-x-auto pb-2 mb-2">
              {catalog.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setActiveCat(c.id)}
                  className={`px-3 py-1 rounded-full text-sm whitespace-nowrap min-h-8 ${
                    activeCat === c.id ? "bg-blue-600" : "bg-slate-800"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {activeCatObj?.products.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addPending(p)}
                  className="bg-slate-800 hover:bg-slate-700 rounded-lg p-3 text-left min-h-12"
                >
                  <div className="text-sm font-medium">{p.name}</div>
                  <div className="text-xs text-slate-400">
                    ${p.priceCop.toLocaleString("es-CO")}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Pending round */}
          {pendingList.length > 0 && (
            <div className="bg-slate-900 rounded-xl p-3 space-y-2">
              <h2 className="font-semibold">Ronda nueva</h2>
              {pendingList.map((p) => (
                <div key={p.product.id} className="flex items-center gap-2">
                  <span className="flex-1 text-sm">{p.product.name}</span>
                  <button
                    onClick={() => setPendingQty(p.product.id, p.qty - 1)}
                    className="w-8 h-8 rounded bg-slate-800"
                  >
                    -
                  </button>
                  <span className="w-6 text-center">{p.qty}</span>
                  <button
                    onClick={() => setPendingQty(p.product.id, p.qty + 1)}
                    className="w-8 h-8 rounded bg-slate-800"
                  >
                    +
                  </button>
                  <input
                    placeholder="nota"
                    value={p.notes}
                    onChange={(e) =>
                      setPending((prev) => ({
                        ...prev,
                        [p.product.id]: { ...prev[p.product.id], notes: e.target.value },
                      }))
                    }
                    className="w-24 px-2 py-1 rounded bg-slate-800 text-xs"
                  />
                </div>
              ))}
              <button
                onClick={submitRound}
                disabled={submitting}
                className="w-full py-2 rounded bg-green-600 hover:bg-green-500 disabled:opacity-50 font-semibold min-h-12"
              >
                {submitting ? "Enviando..." : "Enviar Ronda"}
              </button>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setShowPreCheck(true)}
              className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 min-h-12"
            >
              Modo Cliente
            </button>
            <button
              onClick={() => setShowPay(true)}
              className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-500 min-h-12"
            >
              Cobrar
            </button>
            <button
              onClick={() => setShowMove(true)}
              className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 min-h-12"
            >
              Mover Mesa
            </button>
            <button
              onClick={() => setShowMerge(true)}
              className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 min-h-12"
            >
              Fusionar
            </button>
          </div>
        </>
      )}

      {showVoid && (
        <VoidModal
          orderId={order.id}
          itemId={showVoid}
          onClose={() => setShowVoid(null)}
          onDone={() => {
            setShowVoid(null);
            fetchOrder();
          }}
        />
      )}
      {showPay && (
        <PaymentModal
          order={order}
          onClose={() => setShowPay(false)}
          onDone={() => {
            setShowPay(false);
            fetchOrder();
          }}
        />
      )}
      {showPreCheck && (
        <PreCheckModal order={order} onClose={() => setShowPreCheck(false)} />
      )}
      {showMove && (
        <MoveTableModal
          orderId={order.id}
          onClose={() => setShowMove(false)}
          onDone={() => {
            setShowMove(false);
            fetchOrder();
          }}
        />
      )}
      {showMerge && (
        <MergeTableModal
          orderId={order.id}
          onClose={() => setShowMerge(false)}
          onDone={() => {
            setShowMerge(false);
            fetchOrder();
          }}
        />
      )}
    </div>
  );
}