import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, FileCheck2, Loader2, Printer, Search, Ticket, UserCheck, WifiOff, X } from "lucide-react";
import api from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { formatCop } from "../../lib/utils";
import {
  idbGet,
  idbPut,
  type CachedTablesRecord,
  type OfflineOrderEnvelope,
} from "../../lib/offline/offlineDb";
import {
  enqueueOfflineMutation,
  generateClientUuid,
  isBrowserOnline,
  isNetworkError,
} from "../../lib/offline/offlineSync";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import { toast } from "sonner";

interface OpenShiftOption {
  id: string;
  cashRegisterId: string;
  cashRegister?: { id: string; name: string } | null;
}

interface DianStatusSummary {
  enabled: boolean;
  configured: boolean;
  environment: string;
}

interface CustomerOption {
  id: string;
  docType: "CC" | "NIT" | "CE" | "PASAPORTE";
  docNumber: string;
  name: string;
  email: string | null;
}

interface DianOrderEvent {
  orderId: string;
  dianStatus: string;
  dianNumber: string | null;
  dianCude: string | null;
  dianError: string | null;
}

interface CoverValidationResult {
  id: string;
  code: string;
  status: string;
  faceValueCop: number;
  remainingBalanceCop: number;
  expiresAt: string;
  isValid: boolean;
  reason?: string;
}

interface BarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<{ rawValue?: string }[]>;
}

interface WindowWithBarcodeDetector extends Window {
  BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorInstance;
}

export default function PaymentModal({
  order,
  onClose,
  onDone,
}: {
  order: {
    id: string;
    totalCop: number;
    paidCop: number;
    subtotalCop?: number;
    discountCop?: number;
    tipCop?: number;
    cashShiftId?: string;
  };
  onClose: () => void;
  onDone: () => void;
}) {
  const { hasFeature } = useAuth();
  const nightclubEnabled = hasFeature("nightclub");
  const dianFeatureEnabled = hasFeature("dian");
  const { activeBranchId } = useBranch();
  const branchKey = activeBranchId ?? "default";
  const isOfflineOrder = order.id.startsWith("offline:") || !isBrowserOnline();
  const [totalCop, setTotalCop] = useState(order.totalCop);
  const [paidCopState, setPaidCopState] = useState(order.paidCop);
  const [tipCop, setTipCop] = useState(order.tipCop ?? 0);
  const [tipInput, setTipInput] = useState(String(order.tipCop ?? 0));
  const [tipLoading, setTipLoading] = useState(false);
  const remaining = Math.max(0, totalCop - paidCopState);
  const tipBase = Math.max(0, (order.subtotalCop ?? 0) - (order.discountCop ?? 0));
  const suggestedTip = Math.round(tipBase * 0.1);
  const [cash, setCash] = useState(String(remaining));
  const [nequi, setNequi] = useState("0");
  const [card, setCard] = useState("0");
  const [activeMethod, setActiveMethod] = useState<"CASH" | "NEQUI" | "CARD">("CASH");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openShifts, setOpenShifts] = useState<OpenShiftOption[]>([]);
  const [cashRegisterId, setCashRegisterId] = useState<string>("");
  const [hasThermalPrinter, setHasThermalPrinter] = useState(false);
  const [paidResult, setPaidResult] = useState<{ changeCop: number } | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState(false);

  // V2.5: Consumable Cover redemption state
  const [coverOpen, setCoverOpen] = useState(false);
  const [coverCode, setCoverCode] = useState("");
  const [coverCheckLoading, setCoverCheckLoading] = useState(false);
  const [coverRedeemLoading, setCoverRedeemLoading] = useState(false);
  const [coverPreview, setCoverPreview] = useState<CoverValidationResult | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const attemptClientUuidRef = useRef<string | null>(null);

  useEffect(() => {
    setPaidCopState(order.paidCop);
    attemptClientUuidRef.current = null;
  }, [order.paidCop, order.id]);

  // V2.0: DIAN & Customer billing state
  const [dianEnabled, setDianEnabled] = useState(false);
  const [withCustomer, setWithCustomer] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerOption[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [docType, setDocType] = useState<"CC" | "NIT" | "CE" | "PASAPORTE">("CC");
  const [docNumber, setDocNumber] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [dianResult, setDianResult] = useState<DianOrderEvent | null>(null);

  const checkPrinters = useCallback(() => {
    api
      .get("/printers")
      .then((res) => {
        const data = res.data as {
          agentOnline?: boolean;
          printers?: { role: string; type: string; isActive: boolean }[];
        };
        const hasPrinter = Boolean(
          data.agentOnline &&
            (data.printers ?? []).some(
              (p) => p.isActive && p.role === "CASHIER" && p.type !== "BROWSER",
            ),
        );
        setHasThermalPrinter(hasPrinter);
      })
      .catch(() => setHasThermalPrinter(false));
  }, []);

  useEffect(() => {
    api
      .get("/shifts/active")
      .then((res) => {
        const shifts = (res.data?.shifts ?? []) as OpenShiftOption[];
        setOpenShifts(shifts);
        const matching = shifts.find((s) => s.id === order.cashShiftId);
        setCashRegisterId(matching?.cashRegisterId ?? shifts[0]?.cashRegisterId ?? "");
      })
      .catch(() => {
        /* ignore */
      });
    checkPrinters();
    if (dianFeatureEnabled) {
      api
        .get("/dian/status")
        .then((res) => {
          const d = res.data as DianStatusSummary;
          setDianEnabled(Boolean(d?.enabled));
        })
        .catch(() => setDianEnabled(false));
    } else {
      setDianEnabled(false);
    }
  }, [order.cashShiftId, checkPrinters, dianFeatureEnabled]);

  useEffect(() => {
    if (!dianEnabled || !withCustomer) return;
    const term = customerSearch.trim();
    if (term.length < 2) {
      setCustomerResults([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get(`/customers?search=${encodeURIComponent(term)}`)
        .then((res) => setCustomerResults((res.data ?? []) as CustomerOption[]))
        .catch(() => setCustomerResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [dianEnabled, withCustomer, customerSearch]);

  useSocketEvent("printer:status", checkPrinters);
  useSocketEvent("dian:updated", (payload: unknown) => {
    if (typeof payload !== "object" || payload === null) return;
    const ev = payload as Partial<DianOrderEvent>;
    if (ev.orderId === order.id && typeof ev.dianStatus === "string") {
      setDianResult({
        orderId: ev.orderId,
        dianStatus: ev.dianStatus,
        dianNumber: typeof ev.dianNumber === "string" ? ev.dianNumber : null,
        dianCude: typeof ev.dianCude === "string" ? ev.dianCude : null,
        dianError: typeof ev.dianError === "string" ? ev.dianError : null,
      });
    }
  });

  async function applyTip(nextTip: number) {
    setTipLoading(true);
    setError(null);
    try {
      const res = await api.patch(`/orders/${order.id}/tip`, { tipCop: nextTip });
      if (res.data?.status === "PAID") {
        toast.success("Comanda cubierta con pagos previos");
        onDone();
        return;
      }
      const newTotal = typeof res.data?.totalCop === "number" ? res.data.totalCop : totalCop;
      setTotalCop(newTotal);
      setTipCop(nextTip);
      setTipInput(String(nextTip));
      const nextRemaining = Math.max(0, newTotal - paidCopState);
      const cashAmount = Number(cash) || 0;
      const nequiAmount = Number(nequi) || 0;
      const cardAmount = Number(card) || 0;
      const otherAmounts =
        activeMethod === "CASH"
          ? nequiAmount + cardAmount
          : activeMethod === "NEQUI"
            ? cashAmount + cardAmount
            : cashAmount + nequiAmount;
      if (otherAmounts === 0) {
        setMethodAmount(activeMethod, String(nextRemaining));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setTipLoading(false);
    }
  }

  const cashN = Number(cash) || 0;
  const nequiN = Number(nequi) || 0;
  const cardN = Number(card) || 0;
  const totalIngresado = cashN + nequiN + cardN;
  const change = Math.max(0, cashN - Math.max(0, remaining - nequiN - cardN));
  const restante = Math.max(0, remaining - totalIngresado);

  const quickCash = [10000, 20000, 50000, 100000];

  function setMethodAmount(method: "CASH" | "NEQUI" | "CARD", val: string) {
    if (method === "CASH") setCash(val);
    else if (method === "NEQUI") setNequi(val);
    else setCard(val);
  }

  function getMethodAmount(method: "CASH" | "NEQUI" | "CARD") {
    return method === "CASH" ? cash : method === "NEQUI" ? nequi : card;
  }

  function addCash(amount: number) {
    setCash(String((Number(cash) || 0) + amount));
  }

  function splitEqual(n: number) {
    if (!Number.isFinite(n) || n < 2) return;
    const part = Math.min(remaining, Math.ceil(remaining / Math.trunc(n)));
    if (activeMethod !== "CASH") setCash("0");
    if (activeMethod !== "NEQUI") setNequi("0");
    if (activeMethod !== "CARD") setCard("0");
    setMethodAmount(activeMethod, String(part));
  }

  async function printReceipt() {
    setPrintingReceipt(true);
    try {
      await api.post(`/printing/receipt/${order.id}`);
      toast.success("Recibo enviado a impresora térmica");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo imprimir el recibo");
    } finally {
      setPrintingReceipt(false);
    }
  }

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      const parsedTip = Math.max(0, Math.trunc(Number(tipInput) || 0));
      let effectiveTotal = totalCop;
      let localCash = cashN;
      let localNequi = nequiN;
      let localCard = cardN;

      if (!isOfflineOrder && parsedTip !== tipCop) {
        const tipRes = await api.patch(`/orders/${order.id}/tip`, {
          tipCop: parsedTip,
        });
        if (tipRes.data?.status === "PAID") {
          toast.success("Comanda cubierta con pagos previos");
          onDone();
          return;
        }
        effectiveTotal =
          typeof tipRes.data?.totalCop === "number"
            ? tipRes.data.totalCop
            : totalCop;
        setTotalCop(effectiveTotal);
        setTipCop(parsedTip);
        setTipInput(String(parsedTip));

        const nextRemaining = Math.max(0, effectiveTotal - paidCopState);
        const otherAmounts =
          activeMethod === "CASH"
            ? localNequi + localCard
            : activeMethod === "NEQUI"
              ? localCash + localCard
              : localCash + localNequi;
        if (otherAmounts === 0) {
          if (activeMethod === "CASH") {
            localCash = nextRemaining;
            setCash(String(nextRemaining));
          } else if (activeMethod === "NEQUI") {
            localNequi = nextRemaining;
            setNequi(String(nextRemaining));
          } else {
            localCard = nextRemaining;
            setCard(String(nextRemaining));
          }
        }
      }

      const payments: { method: string; amountCop: number }[] = [];
      if (localCash > 0) payments.push({ method: "CASH", amountCop: localCash });
      if (localNequi > 0) payments.push({ method: "NEQUI", amountCop: localNequi });
      if (localCard > 0) payments.push({ method: "CARD", amountCop: localCard });
      if (payments.length === 0) {
        setError("Ingresa un monto");
        return;
      }

      const attemptClientUuid =
        attemptClientUuidRef.current ?? (attemptClientUuidRef.current = generateClientUuid());

      const payload: {
        cashRegisterId?: string;
        clientUuid?: string;
        payments: { method: string; amountCop: number }[];
        customerId?: string;
        customer?: {
          docType: "CC" | "NIT" | "CE" | "PASAPORTE";
          docNumber: string;
          name: string;
          email?: string;
        };
      } = { payments, clientUuid: attemptClientUuid };
      if (openShifts.length >= 2 && cashRegisterId) {
        payload.cashRegisterId = cashRegisterId;
      }
      if (dianEnabled && withCustomer) {
        if (selectedCustomerId) {
          payload.customerId = selectedCustomerId;
        } else {
          if (docNumber.trim().length < 4 || customerName.trim().length < 2) {
            setError("Ingresa el documento y nombre del cliente para la factura electrónica");
            return;
          }
          payload.customer = {
            docType,
            docNumber: docNumber.trim(),
            name: customerName.trim(),
            email: customerEmail.trim() || undefined,
          };
        }
      }

      if (isOfflineOrder) {
        if (localCash <= 0 || localNequi > 0 || localCard > 0) {
          setError("En modo offline solo se pueden registrar cobros en Efectivo");
          return;
        }
        const existingEnv = await idbGet<OfflineOrderEnvelope>("offline_orders", order.id);
        const orderClientUuid = order.id.startsWith("offline:")
          ? order.id.slice("offline:".length)
          : existingEnv?.order.clientUuid;

        await enqueueOfflineMutation({
          branchId: branchKey,
          action: "RECORD_PAYMENT",
          clientUuid: attemptClientUuid,
          payloadJson: {
            orderId: order.id,
            ...(orderClientUuid ? { orderClientUuid } : {}),
            ...(openShifts.length >= 2 && cashRegisterId ? { cashRegisterId } : {}),
            payments: [{ method: "CASH", amountCop: localCash }],
          },
        });
        attemptClientUuidRef.current = null;

        if (existingEnv) {
          const nextPaid = existingEnv.order.paidCop + Math.min(localCash, remaining);
          const isPaid = existingEnv.order.totalCop > 0 && nextPaid >= existingEnv.order.totalCop;
          await idbPut<OfflineOrderEnvelope>("offline_orders", {
            ...existingEnv,
            updatedAt: new Date().toISOString(),
            order: {
              ...existingEnv.order,
              paidCop: nextPaid,
              status: isPaid ? "PAID" : existingEnv.order.status,
            },
          });
          if (isPaid && existingEnv.order.tableId) {
            const cachedTables = await idbGet<CachedTablesRecord>("cached_tables", branchKey);
            if (cachedTables) {
              await idbPut<CachedTablesRecord>("cached_tables", {
                ...cachedTables,
                tables: cachedTables.tables.map((t) =>
                  t.id === existingEnv.order.tableId
                    ? { ...t, status: "FREE", orderId: null }
                    : t,
                ),
                updatedAt: new Date().toISOString(),
              });
            }
          }
        }

        const changeCop = Math.max(0, localCash - remaining);
        toast.success(
          changeCop > 0
            ? `Cobro offline registrado · Vueltas: ${formatCop(changeCop)}`
            : "Cobro en efectivo registrado en modo offline (pendiente de sincronizar)",
        );
        onDone();
        return;
      }

      const res = await api.post(`/orders/${order.id}/payments`, payload);
      attemptClientUuidRef.current = null;
      const changeCop = res.data?.changeCop ?? 0;
      if (changeCop > 0) {
        toast.success(`Pago registrado · Entregar vueltas: ${formatCop(changeCop)}`, { duration: 6000 });
      } else {
        toast.success("Pago registrado");
      }

      if (res.data?.status === "PAID" && (hasThermalPrinter || dianEnabled)) {
        if (dianEnabled) {
          setDianResult({
            orderId: order.id,
            dianStatus: res.data?.dianStatus ?? "PENDING",
            dianNumber: res.data?.dianNumber ?? null,
            dianCude: res.data?.dianCude ?? null,
            dianError: res.data?.dianError ?? null,
          });
        }
        setPaidResult({ changeCop });
        return;
      }
      onDone();
    } catch (e) {
      if (isNetworkError(e) && cashN > 0 && nequiN === 0 && cardN === 0) {
        const existingEnv = await idbGet<OfflineOrderEnvelope>("offline_orders", order.id);
        const orderClientUuid = order.id.startsWith("offline:")
          ? order.id.slice("offline:".length)
          : existingEnv?.order.clientUuid;
        await enqueueOfflineMutation({
          branchId: branchKey,
          action: "RECORD_PAYMENT",
          clientUuid: attemptClientUuidRef.current ?? generateClientUuid(),
          payloadJson: {
            orderId: order.id,
            ...(orderClientUuid ? { orderClientUuid } : {}),
            ...(openShifts.length >= 2 && cashRegisterId ? { cashRegisterId } : {}),
            payments: [{ method: "CASH", amountCop: cashN }],
          },
        });
        attemptClientUuidRef.current = null;
        toast.success("Sin señal: cobro en efectivo encolado en modo offline");
        onDone();
        return;
      }
      if (!isNetworkError(e)) {
        attemptClientUuidRef.current = null;
      }
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  async function validateCover(rawCode?: string) {
    const clean = (rawCode ?? coverCode).trim().toUpperCase();
    if (!clean) return;
    setCoverCode(clean);
    setCoverCheckLoading(true);
    setError(null);
    try {
      const res = await api.get(`/covers/validate/${encodeURIComponent(clean)}`);
      setCoverPreview(res.data as CoverValidationResult);
    } catch (e) {
      setCoverPreview(null);
      toast.error(e instanceof Error ? e.message : "No se pudo validar el cover");
    } finally {
      setCoverCheckLoading(false);
    }
  }

  async function redeemCover() {
    const clean = (coverPreview?.code ?? coverCode).trim().toUpperCase();
    if (!clean) return;
    setCoverRedeemLoading(true);
    setError(null);
    try {
      const res = await api.post(`/orders/${order.id}/redeem-cover`, { code: clean });
      const appliedCop = Number(res.data?.appliedCop ?? 0);
      const nextPaid = Number(res.data?.order?.paidCop ?? paidCopState + appliedCop);
      const nextTotal = Number(res.data?.order?.totalCop ?? totalCop);
      toast.success(`Cover ${clean} aplicado: -${formatCop(appliedCop)}`);
      setCoverCode("");
      setCoverPreview(null);
      if (res.data?.order?.status === "PAID") {
        onDone();
        return;
      }
      setPaidCopState(nextPaid);
      setTotalCop(nextTotal);
      const nextRemaining = Math.max(0, nextTotal - nextPaid);
      setMethodAmount(activeMethod, String(nextRemaining));
      if (activeMethod !== "CASH") setCash("0");
      if (activeMethod !== "NEQUI") setNequi("0");
      if (activeMethod !== "CARD") setCard("0");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al redimir cover");
    } finally {
      setCoverRedeemLoading(false);
    }
  }

  useEffect(() => {
    if (!scannerOpen) return;
    let active = true;
    let stream: MediaStream | null = null;
    let intervalId: number | null = null;
    setScannerError(null);

    const w = window as WindowWithBarcodeDetector;
    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerError("Tu navegador no permite acceso a la cámara. Ingresa el código manualmente.");
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then((mediaStream) => {
        if (!active) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = mediaStream;
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          void videoRef.current.play();
        }
        if (!w.BarcodeDetector) {
          setScannerError(
            "Escaneo automático no soportado en este navegador. Lee el código del ticket e ingrésalo manualmente.",
          );
          return;
        }
        const detector = new w.BarcodeDetector({ formats: ["qr_code", "code_128"] });
        intervalId = window.setInterval(async () => {
          if (!active || !videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const raw = codes[0]?.rawValue?.trim();
            if (raw) {
              const extracted = raw.includes("/") ? raw.split("/").pop() ?? raw : raw;
              setScannerOpen(false);
              setCoverOpen(true);
              void validateCover(extracted);
            }
          } catch {
            /* ignore transient detection frames */
          }
        }, 350);
      })
      .catch(() => {
        if (active) {
          setScannerError("No se pudo abrir la cámara. Verifica permisos o digita el código.");
        }
      });

    return () => {
      active = false;
      if (intervalId !== null) window.clearInterval(intervalId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [scannerOpen]);

  const methodTabs: { key: "CASH" | "NEQUI" | "CARD"; label: string }[] = [
    { key: "CASH", label: "Efectivo" },
    { key: "NEQUI", label: "Nequi" },
    { key: "CARD", label: "Datáfono" },
  ];

  if (paidResult) {
    return (
      <Modal open={true} onClose={onDone} title="Pago completado">
        <div className="space-y-4 text-center py-2">
          <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <div>
            <div className="font-semibold text-base">Comanda cerrada</div>
            {paidResult.changeCop > 0 && (
              <div className="text-sm text-emerald-600 dark:text-emerald-400 font-bold tabular-nums mt-1">
                Entregar vueltas: {formatCop(paidResult.changeCop)}
              </div>
            )}
          </div>
          {dianEnabled && dianResult && (
            <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-left space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1.5">
                  <FileCheck2 className="w-4 h-4 text-amber-500" />
                  Factura Electrónica DIAN
                </span>
                {dianResult.dianStatus === "ISSUED" ? (
                  <Badge tone="success">Emitida {dianResult.dianNumber ?? ""}</Badge>
                ) : dianResult.dianStatus === "FAILED" ? (
                  <Badge tone="danger">Requiere revisión</Badge>
                ) : (
                  <Badge tone="warning">
                    <span className="inline-flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Emitiendo ante DIAN...
                    </span>
                  </Badge>
                )}
              </div>
              {dianResult.dianCude && (
                <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 break-all">
                  CUDE: {dianResult.dianCude}
                </div>
              )}
              {dianResult.dianError && (
                <div className="text-xs text-rose-500">{dianResult.dianError}</div>
              )}
            </div>
          )}
          <div className="flex gap-2">
            {hasThermalPrinter && (
              <Button
                variant="secondary"
                onClick={printReceipt}
                disabled={printingReceipt}
                className="flex-1"
              >
                <Printer className="w-4 h-4" />
                {printingReceipt ? "Enviando..." : "Imprimir recibo"}
              </Button>
            )}
            <Button variant="primary" onClick={onDone} className="flex-1">
              Listo
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={true} onClose={onClose} title="Cobrar" closeOnBackdrop={false} closeOnEscape={false}>
      <div className="space-y-4">
        <div className="text-center">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Saldo pendiente</div>
          <div className="text-3xl font-bold tabular-nums">{formatCop(remaining)}</div>
        </div>

        {error && <div className="text-sm text-rose-500">{error}</div>}
        {isOfflineOrder && (
          <div className="rounded-xl p-2.5 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Modo local sin internet: confirma pagos en Efectivo para sincronizar luego.</span>
          </div>
        )}

        {openShifts.length >= 2 && (
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
              Caja donde ingresa el pago
            </label>
            <select
              value={cashRegisterId}
              onChange={(e) => setCashRegisterId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
            >
              {openShifts.map((s) => (
                <option key={s.id} value={s.cashRegisterId}>
                  {s.cashRegister?.name ?? "Caja"}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 border border-slate-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">Propina voluntaria</span>
            <span className="text-sm font-semibold tabular-nums">{formatCop(tipCop)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => applyTip(0)}
              disabled={tipLoading}
              className={`px-2.5 py-1.5 rounded-lg text-xs border transition ${
                tipCop === 0
                  ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400"
              }`}
            >
              Sin propina
            </button>
            <button
              onClick={() => applyTip(suggestedTip)}
              disabled={tipLoading || suggestedTip === 0}
              className={`px-2.5 py-1.5 rounded-lg text-xs border transition ${
                tipCop === suggestedTip && suggestedTip > 0
                  ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400"
              }`}
            >
              +10% sugerida ({formatCop(suggestedTip)})
            </button>
            <input
              type="number"
              inputMode="numeric"
              value={tipInput}
              onChange={(e) => setTipInput(e.target.value)}
              onBlur={() => {
                const next = Math.max(0, Math.trunc(Number(tipInput) || 0));
                if (next !== tipCop) applyTip(next);
              }}
              className="w-24 px-2 py-1.5 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-xs tabular-nums"
              placeholder="Otra"
            />
          </div>
        </div>

        {/* V2.5: Cover Consumible */}
        {nightclubEnabled && (
        <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setCoverOpen((v) => !v)}
              className="flex items-center gap-2 text-xs font-medium text-amber-600 dark:text-amber-400"
            >
              <Ticket className="w-4 h-4 shrink-0" />
              <span>Redimir Cover / Bono de Taquilla</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCoverOpen(true);
                setScannerOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 hover:border-amber-500 whitespace-nowrap shrink-0"
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              {scannerOpen ? "Cerrar cámara" : "Escanear QR"}
            </button>
          </div>

          {scannerOpen && (
            <div className="space-y-2 pt-1">
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full max-h-40 rounded-lg bg-black object-cover"
              />
              {scannerError && (
                <div className="text-xs text-amber-600 dark:text-amber-400">{scannerError}</div>
              )}
            </div>
          )}

          {coverOpen && (
            <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-zinc-800">
              <div className="flex gap-2">
                <input
                  value={coverCode}
                  onChange={(e) => {
                    setCoverCode(e.target.value.toUpperCase());
                    setCoverPreview(null);
                  }}
                  placeholder="Código del cover (ej. C-7842)"
                  className="flex-1 px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-xs uppercase tabular-nums"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={coverCheckLoading || !coverCode.trim()}
                  onClick={() => validateCover()}
                >
                  {coverCheckLoading ? "..." : "Validar"}
                </Button>
              </div>
              {coverPreview && (
                <div
                  className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    coverPreview.isValid
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                      : "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
                  }`}
                >
                  <div>
                    <div className="font-semibold">
                      {coverPreview.code} · Saldo: {formatCop(coverPreview.remainingBalanceCop)}
                    </div>
                    {coverPreview.reason && (
                      <div className="text-[11px] opacity-90">{coverPreview.reason}</div>
                    )}
                  </div>
                  {coverPreview.isValid && remaining > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={coverRedeemLoading}
                      onClick={redeemCover}
                    >
                      {coverRedeemLoading ? "..." : "Aplicar saldo"}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        )}

        <div className="flex gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
          {methodTabs.map((m) => (
            <button
              key={m.key}
              onClick={() => {
                if (m.key === activeMethod) return;
                const others = methodTabs.filter((x) => x.key !== m.key && x.key !== activeMethod);
                const prevAmount = Number(getMethodAmount(activeMethod)) || 0;
                const otherSum = others.reduce((s, x) => s + (Number(getMethodAmount(x.key)) || 0), 0);
                if (prevAmount === remaining && otherSum === 0) {
                  setMethodAmount(m.key, String(remaining));
                  setMethodAmount(activeMethod, "0");
                }
                setActiveMethod(m.key);
              }}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${
                activeMethod === m.key ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div>
          <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1.5">Monto ({methodTabs.find((m) => m.key === activeMethod)?.label})</label>
          <input
            type="number"
            inputMode="numeric"
            value={getMethodAmount(activeMethod)}
            onChange={(e) => setMethodAmount(activeMethod, e.target.value)}
            className="w-full px-3 py-3 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] text-zinc-500 mr-1">Dividir saldo:</span>
          {[2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => splitEqual(n)}
              className="min-h-10 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 tabular-nums"
            >
              ÷{n} ({formatCop(Math.min(remaining, Math.ceil(remaining / n)))})
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              const others =
                (activeMethod === "CASH" ? 0 : cashN) +
                (activeMethod === "NEQUI" ? 0 : nequiN) +
                (activeMethod === "CARD" ? 0 : cardN);
              setMethodAmount(activeMethod, String(Math.max(0, remaining - others)));
            }}
            className="min-h-10 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30"
          >
            Restante
          </button>
        </div>

        {activeMethod === "CASH" && (
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const others = nequiN + cardN;
                setCash(String(Math.max(0, remaining - others)));
              }}
              className="min-h-11 px-2 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700"
            >
              Exacto
            </button>
            {quickCash.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => addCash(q)}
                className="min-h-11 px-2 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 tabular-nums"
              >
                +{formatCop(q)}
              </button>
            ))}
          </div>
        )}

        {(activeMethod === "NEQUI" || activeMethod === "CARD") && (
          <button
            type="button"
            onClick={() => {
              const current = activeMethod === "NEQUI" ? nequiN : cardN;
              const others = totalIngresado - current;
              setMethodAmount(activeMethod, String(Math.max(0, remaining - others)));
            }}
            className="w-full py-2 rounded-lg text-sm bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            Poner restante
          </button>
        )}

        <div className="flex flex-wrap gap-2 text-xs">
          {cashN > 0 && (
            <button
              type="button"
              onClick={() => setCash("0")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700"
            >
              Efectivo {formatCop(cashN)}
              <X className="w-3 h-3" />
            </button>
          )}
          {nequiN > 0 && (
            <button
              type="button"
              onClick={() => setNequi("0")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700"
            >
              Nequi {formatCop(nequiN)}
              <X className="w-3 h-3" />
            </button>
          )}
          {cardN > 0 && (
            <button
              type="button"
              onClick={() => setCard("0")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700"
            >
              Datáfono {formatCop(cardN)}
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 space-y-1 text-sm border border-slate-200 dark:border-zinc-800">
          <div className="flex justify-between">
            <span className="text-zinc-500 dark:text-zinc-400">Total ingresado</span>
            <span className="tabular-nums font-medium">{formatCop(totalIngresado)}</span>
          </div>
          {restante > 0 && (
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Saldo restante</span>
              <span className="tabular-nums text-amber-600 dark:text-amber-400">{formatCop(restante)}</span>
            </div>
          )}
          {change > 0 && (
            <div className="mt-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3 py-2 flex justify-between items-center font-bold text-emerald-700 dark:text-emerald-300">
              <span>Vueltas a entregar</span>
              <span className="text-xl tabular-nums">{formatCop(change)}</span>
            </div>
          )}
        </div>

        {dianEnabled && (
          <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <UserCheck className="w-4 h-4 text-amber-500 shrink-0" />
                <div className="text-xs">
                  <div className="font-medium">Factura Electrónica a nombre de cliente</div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {withCustomer ? "Ingresa o busca cliente" : "Consumidor Final (222222222222)"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWithCustomer((v) => !v);
                  setSelectedCustomerId(null);
                }}
                aria-label="Facturar con datos de cliente"
                className={`relative w-10 h-5 rounded-full transition shrink-0 ${
                  withCustomer ? "bg-amber-500" : "bg-slate-300 dark:bg-zinc-700"
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${
                    withCustomer ? "left-5" : "left-0.5"
                  }`}
                />
              </button>
            </div>

            {withCustomer && (
              <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-zinc-800">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={customerSearch}
                    onChange={(e) => {
                      setCustomerSearch(e.target.value);
                      setSelectedCustomerId(null);
                    }}
                    placeholder="Buscar cliente registrado por cédula, NIT o nombre..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-xs"
                  />
                </div>
                {customerResults.length > 0 && !selectedCustomerId && (
                  <div className="max-h-28 overflow-y-auto rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 divide-y divide-slate-100 dark:divide-zinc-700">
                    {customerResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(c.id);
                          setDocType(c.docType);
                          setDocNumber(c.docNumber);
                          setCustomerName(c.name);
                          setCustomerEmail(c.email ?? "");
                          setCustomerSearch(`${c.name} (${c.docNumber})`);
                        }}
                        className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-amber-500/10 flex justify-between gap-2"
                      >
                        <span className="font-medium truncate">{c.name}</span>
                        <span className="text-zinc-500 tabular-nums shrink-0">
                          {c.docType} {c.docNumber}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={docType}
                    onChange={(e) => {
                      setSelectedCustomerId(null);
                      setDocType(e.target.value as "CC" | "NIT" | "CE" | "PASAPORTE");
                    }}
                    className="px-2 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-xs"
                  >
                    <option value="CC">C.C.</option>
                    <option value="NIT">NIT</option>
                    <option value="CE">C.E.</option>
                    <option value="PASAPORTE">Pasaporte</option>
                  </select>
                  <input
                    value={docNumber}
                    onChange={(e) => {
                      setSelectedCustomerId(null);
                      setDocNumber(e.target.value);
                    }}
                    placeholder="Documento *"
                    className="col-span-2 px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-xs tabular-nums"
                  />
                </div>
                <input
                  value={customerName}
                  onChange={(e) => {
                    setSelectedCustomerId(null);
                    setCustomerName(e.target.value);
                  }}
                  placeholder="Nombre completo o Razón Social *"
                  className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-xs"
                />
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => {
                    setSelectedCustomerId(null);
                    setCustomerEmail(e.target.value);
                  }}
                  placeholder="Correo electrónico (para envío de factura DIAN)"
                  className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-xs"
                />
              </div>
            )}
          </div>
        )}

        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">
            Cancelar
          </Button>
          <Button variant="primary" onClick={submit} disabled={loading || tipLoading} className="flex-1">
            {loading ? "..." : "Confirmar pago"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
