import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { modalManager } from '../../services/modalManager';
import { authClient } from '../../services/authClient';
import { parseReturnReceiptCode, ParsedReceiptPayload } from '../../utils/returnReceiptParser';
import {
  X,
  RotateCcw,
  QrCode,
  Search,
  Camera,
  Video,
  VideoOff,
  Upload,
  Zap,
  Volume2,
  VolumeX,
  CheckCircle2,
  AlertCircle,
  PackageCheck,
  Printer,
  Clock,
  Banknote,
  CreditCard,
  Smartphone,
  ShieldCheck,
  History,
  Plus,
  Minus,
  Receipt,
  RefreshCw,
  ArrowLeft,
  FileText,
} from 'lucide-react';

export interface NormalizedReturnOrderItem {
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  unitPrice: number;
  purchasedQty: number;
  returnedQty: number;
  remainingQty: number;
  lineTotal: number;
}

export interface PriorReturnRecord {
  id: string;
  refund_amount: string;
  refund_method: string;
  performed_by: string;
  reason?: string;
  created_at?: string;
  items?: Array<{
    id: string;
    variant_id: string;
    quantity: string;
    refund_amount: string;
  }>;
}

export interface LoadedReturnOrder {
  id: string;
  orderNumber: string;
  createdAt: string;
  customerName: string;
  locationName: string;
  cashierName?: string;
  totalAmount: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  status: string;
  totalRefunded: number;
  remainingRefundable: number;
  items: NormalizedReturnOrderItem[];
  priorReturns: PriorReturnRecord[];
}

export interface CompletedReturnReceipt {
  returnRecord: {
    id: string;
    order_id: string;
    refund_amount: string;
    refund_method: string;
    performed_by: string;
    reason?: string;
    created_at?: string;
  };
  items: Array<{
    id: string;
    return_id: string;
    variant_id: string;
    quantity: string;
    refund_amount: string;
    productName?: string;
    variantName?: string;
    sku?: string;
  }>;
  orderNumber: string;
  customerName: string;
  locationName: string;
}

interface RecentSaleSummary {
  id: string;
  order_number: string;
  total_amount: string;
  payment_status: string;
  status: string;
  payment_method?: string | null;
  customer_name?: string | null;
  location_name?: string | null;
  items_count: number;
  refunded_amount: string;
  created_at?: string;
}

interface RecentReturnSummary {
  id: string;
  order_id: string;
  order_number: string;
  order_total: string;
  refund_amount: string;
  refund_method: string;
  performed_by: string;
  reason?: string;
  payment_status: string;
  customer_name?: string | null;
  items_count: number;
  created_at?: string;
}

export type RefundTenderOption = 'Cash' | 'Credit Card' | 'Mobile Money';

interface ReturnRefundModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderNumberInput: string;
  onOrderNumberInputChange: (val: string) => void;
  onLookupOrder: (lookupValue?: string) => Promise<void>;
  lookupLoading: boolean;
  loadedOrder: LoadedReturnOrder | null;
  onClearLoadedOrder: () => void;
  returnItemsState: { [variantId: string]: { qty: number } };
  onChangeReturnItemQty: (variantId: string, qty: number) => void;
  onReturnAllRemaining: () => void;
  onClearReturnSelection: () => void;
  refundMethod: RefundTenderOption;
  onChangeRefundMethod: (method: RefundTenderOption) => void;
  returnError: string | null;
  onClearReturnError: () => void;
  onConfirmReturn: (reasonText: string) => Promise<void>;
  returnSubmitting: boolean;
  completedReturn: CompletedReturnReceipt | null;
  onResetForAnotherReturn: () => void;
  isShiftOpen: boolean;
  formatCurrency: (amount: number) => string;
  serverAuthorityNotice: string;
}

const RETURN_REASON_PRESETS = [
  'Customer Changed Mind',
  'Defective / Damaged',
  'Wrong Item / Size',
  'Expired / Quality Issue',
  'Billing / Pricing Error',
  'Other',
] as const;

export const ReturnRefundModal: React.FC<ReturnRefundModalProps> = ({
  isOpen,
  onClose,
  orderNumberInput,
  onOrderNumberInputChange,
  onLookupOrder,
  lookupLoading,
  loadedOrder,
  onClearLoadedOrder,
  returnItemsState,
  onChangeReturnItemQty,
  onReturnAllRemaining,
  onClearReturnSelection,
  refundMethod,
  onChangeRefundMethod,
  returnError,
  onClearReturnError,
  onConfirmReturn,
  returnSubmitting,
  completedReturn,
  onResetForAnotherReturn,
  isShiftOpen,
  formatCurrency,
  serverAuthorityNotice,
}) => {
  const [activeTab, setActiveTab] = useState<'process' | 'history'>('process');
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [scanFlash, setScanFlash] = useState<boolean>(false);
  const [lastParsedScan, setLastParsedScan] = useState<ParsedReceiptPayload | null>(null);

  const [reasonCategory, setReasonCategory] = useState<string>(RETURN_REASON_PRESETS[0]);
  const [reasonNotes, setReasonNotes] = useState<string>('');
  const [showPriorReturns, setShowPriorReturns] = useState<boolean>(false);

  const [recentSales, setRecentSales] = useState<RecentSaleSummary[]>([]);
  const [recentSalesLoading, setRecentSalesLoading] = useState<boolean>(false);
  const [recentReturns, setRecentReturns] = useState<RecentReturnSummary[]>([]);
  const [recentReturnsLoading, setRecentReturnsLoading] = useState<boolean>(false);
  const [historyFilter, setHistoryFilter] = useState<string>('');

  const html5QrRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastScanTimestampRef = useRef<number>(0);

  // Register modal with modalManager so POS terminal hotkeys are suppressed
  useEffect(() => {
    if (isOpen) {
      modalManager.registerModal('pos-return-refund-modal', {
        closeOnEscape: true,
        onEscape: onClose,
        titleId: 'pos-return-refund-modal-title',
      });
      void fetchRecentSales();
    }
    return () => {
      if (isOpen) {
        modalManager.unregisterModal('pos-return-refund-modal');
      }
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      void stopCameraScan();
      setScannerOpen(false);
      setCameraError(null);
      setLastParsedScan(null);
      setReasonNotes('');
      setReasonCategory(RETURN_REASON_PRESETS[0]);
      setActiveTab('process');
    } else if (!loadedOrder && !completedReturn) {
      setTimeout(() => searchInputRef.current?.focus(), 120);
    }
  }, [isOpen]);

  useEffect(() => {
    if (activeTab === 'history' && isOpen) {
      void fetchRecentReturns(historyFilter);
    }
    if (activeTab !== 'process') {
      void stopCameraScan();
      setScannerOpen(false);
    }
  }, [activeTab, isOpen]);

  useEffect(() => {
    if (scannerOpen && activeTab === 'process' && isOpen && !completedReturn) {
      const timer = setTimeout(() => {
        void startCameraScan();
      }, 220);
      return () => {
        clearTimeout(timer);
        void stopCameraScan();
      };
    } else {
      void stopCameraScan();
    }
  }, [scannerOpen, activeTab, isOpen, completedReturn]);

  const fetchRecentSales = async (query?: string) => {
    setRecentSalesLoading(true);
    try {
      const params = new URLSearchParams({ limit: '12' });
      if (query && query.trim()) params.set('q', query.trim());
      const res = await fetch(`/api/pos/sales?${params.toString()}`, {
        headers: { Accept: 'application/json', ...authClient.getAuthHeaders() },
        credentials: 'include',
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.sales)) {
        setRecentSales(data.sales);
      }
    } catch {
      // Keep quiet on background list refresh
    } finally {
      setRecentSalesLoading(false);
    }
  };

  const fetchRecentReturns = async (query?: string) => {
    setRecentReturnsLoading(true);
    try {
      const params = new URLSearchParams({ limit: '25' });
      if (query && query.trim()) params.set('q', query.trim());
      const res = await fetch(`/api/pos/returns?${params.toString()}`, {
        headers: { Accept: 'application/json', ...authClient.getAuthHeaders() },
        credentials: 'include',
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.returns)) {
        setRecentReturns(data.returns);
      }
    } catch {
      // Ignore background errors
    } finally {
      setRecentReturnsLoading(false);
    }
  };

  const playBeep = (success: boolean) => {
    if (!soundEnabled) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(success ? 920 : 320, ctx.currentTime);
      gain.gain.setValueAtTime(0.14, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (success ? 0.14 : 0.25));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (success ? 0.14 : 0.25));
    } catch {
      // Ignore WebAudio restrictions
    }
  };

  const stopCameraScan = async () => {
    if (html5QrRef.current) {
      try {
        if (html5QrRef.current.isScanning) {
          await html5QrRef.current.stop();
        }
        html5QrRef.current.clear();
      } catch {
        // Ignore cleanup noise
      }
      html5QrRef.current = null;
    }
    setIsCameraActive(false);
    setTorchOn(false);
  };

  const startCameraScan = async () => {
    setCameraError(null);
    const elementId = 'pos-return-qr-viewfinder';
    if (!document.getElementById(elementId)) return;

    await stopCameraScan();
    try {
      const qr = new Html5Qrcode(elementId);
      html5QrRef.current = qr;
      await qr.start(
        { facingMode: 'environment' },
        {
          fps: 18,
          qrbox: (vw, vh) => {
            const w = vw > 0 ? vw : 360;
            const h = vh > 0 ? vh : 240;
            return {
              width: Math.max(80, Math.floor(w * 0.84)),
              height: Math.max(80, Math.floor(h * 0.76)),
            };
          },
        },
        (decodedText) => {
          void handleDecodedReceiptPayload(decodedText);
        },
        () => {
          // frame loop
        }
      );
      setIsCameraActive(true);
    } catch (err: any) {
      setIsCameraActive(false);
      setCameraError(
        err?.message ||
          'Camera permission denied or unavailable. Enter the receipt number manually or upload a receipt image.'
      );
    }
  };

  const toggleTorch = async () => {
    if (!html5QrRef.current || !isCameraActive) return;
    try {
      const next = !torchOn;
      await html5QrRef.current.applyVideoConstraints({
        // @ts-ignore
        advanced: [{ torch: next }],
      });
      setTorchOn(next);
    } catch {
      setCameraError('Flashlight control is not supported on this camera.');
    }
  };

  const handleDecodedReceiptPayload = async (rawPayload: string) => {
    const now = Date.now();
    if (now - lastScanTimestampRef.current < 1300) return;
    lastScanTimestampRef.current = now;

    const parsed = parseReturnReceiptCode(rawPayload, 'scanner');
    if (!parsed) {
      playBeep(false);
      setCameraError('Scanned code does not match a valid receipt or order number.');
      return;
    }

    playBeep(true);
    setLastParsedScan(parsed);
    setScanFlash(true);
    setTimeout(() => setScanFlash(false), 650);

    onOrderNumberInputChange(parsed.orderLookup);
    onClearReturnError();
    await stopCameraScan();
    setScannerOpen(false);
    await onLookupOrder(parsed.orderLookup);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setCameraError(null);
      const qr = new Html5Qrcode('pos-return-qr-file-helper');
      const result = await qr.scanFile(file, true);
      qr.clear();
      await handleDecodedReceiptPayload(result);
    } catch (err: any) {
      playBeep(false);
      setCameraError(`Could not decode a barcode or QR code from that image: ${err?.message || 'Unrecognized code'}`);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseReturnReceiptCode(orderNumberInput, 'manual');
    const lookup = parsed ? parsed.orderLookup : orderNumberInput.trim();
    if (!lookup) return;
    if (parsed && parsed.sourceType !== 'manual') {
      setLastParsedScan(parsed);
      onOrderNumberInputChange(parsed.orderLookup);
    }
    onClearReturnError();
    await onLookupOrder(lookup);
  };

  const filteredRecentSales = useMemo(() => {
    const q = orderNumberInput.trim().toLowerCase().replace(/^#+/, '');
    if (!q) return recentSales;
    return recentSales.filter(
      (s) =>
        s.order_number.toLowerCase().includes(q) ||
        (s.customer_name || '').toLowerCase().includes(q)
    );
  }, [recentSales, orderNumberInput]);

  const selectedUnitsCount = useMemo(() => {
    if (!loadedOrder) return 0;
    return loadedOrder.items.reduce((sum, item) => sum + (returnItemsState[item.variantId]?.qty || 0), 0);
  }, [loadedOrder, returnItemsState]);

  const selectedLinesCount = useMemo(() => {
    if (!loadedOrder) return 0;
    return loadedOrder.items.filter((item) => (returnItemsState[item.variantId]?.qty || 0) > 0).length;
  }, [loadedOrder, returnItemsState]);

  const totalRemainingUnits = useMemo(() => {
    if (!loadedOrder) return 0;
    return loadedOrder.items.reduce((sum, item) => sum + item.remainingQty, 0);
  }, [loadedOrder]);

  const composedReason = useMemo(() => {
    const trimmedNotes = reasonNotes.trim();
    if (!trimmedNotes) return reasonCategory;
    return `${reasonCategory} — ${trimmedNotes}`;
  }, [reasonCategory, reasonNotes]);

  const handleSubmitReturnClick = async () => {
    if (!loadedOrder || selectedUnitsCount <= 0 || returnSubmitting) return;
    await onConfirmReturn(composedReason);
    void fetchRecentSales();
    if (activeTab === 'history') void fetchRecentReturns(historyFilter);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6 overflow-hidden print:p-0 print:bg-white print:static"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pos-return-refund-modal-title"
    >
      <div className="w-full max-w-5xl h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-white dark:bg-slate-900 border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 rounded-none sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden print:shadow-none print:border-0 print:max-h-none">
        {/* TOP HEADER */}
        <header className="px-4 sm:px-6 py-3.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="pos-return-refund-modal-title"
                className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate"
              >
                Returns & Refunds
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Scan receipt barcode/QR or select a completed sale to issue a server-verified refund
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setActiveTab('process')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'process'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Process Return</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'history'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Recent Returns</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close return modal"
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* MODAL BODY */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* POST-RETURN CONFIRMATION SLIP */}
          {completedReturn && activeTab === 'process' ? (
            <div className="max-w-2xl mx-auto space-y-4">
              <div className="p-5 sm:p-6 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      Return Processed & Restocked
                    </p>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white mt-0.5">
                      Credit Note #{completedReturn.returnRecord.id.slice(0, 12).toUpperCase()}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      Receipt <span className="font-mono font-bold">{completedReturn.orderNumber}</span> •{' '}
                      {completedReturn.customerName}
                    </p>
                  </div>
                </div>
                <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-emerald-200 dark:border-emerald-800/60">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Authoritative Refund Issued
                  </p>
                  <p className="text-2xl font-black font-mono text-emerald-700 dark:text-emerald-400 ui-number">
                    {formatCurrency(Number(completedReturn.returnRecord.refund_amount))}
                  </p>
                  <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    via {completedReturn.returnRecord.refund_method}
                  </p>
                </div>
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap justify-between gap-2 text-xs pb-2.5 border-b border-slate-200 dark:border-slate-700">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Processed By: </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {completedReturn.returnRecord.performed_by}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Reason: </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {completedReturn.returnRecord.reason || 'Customer Return'}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Returned Line Items
                  </p>
                  {completedReturn.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-white truncate">
                          {item.productName || item.variant_id}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {item.variantName ? `${item.variantName} • ` : ''}
                          {item.sku ? `SKU ${item.sku} • ` : ''}
                          Qty returned: {Number(item.quantity)}
                        </p>
                      </div>
                      <span className="font-bold font-mono text-slate-900 dark:text-white ui-number shrink-0">
                        {formatCurrency(Number(item.refund_amount))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Return Slip</span>
                </button>
                <button
                  type="button"
                  onClick={onResetForAnotherReturn}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Scan Next Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[46px] px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : activeTab === 'history' ? (
            /* RECENT RETURNS HISTORY TAB */
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historyFilter}
                    onChange={(e) => setHistoryFilter(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void fetchRecentReturns(historyFilter);
                      }
                    }}
                    placeholder="Search return history by order #, return ID, or cashier..."
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void fetchRecentReturns(historyFilter)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${recentReturnsLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {recentReturnsLoading ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  Loading recent return records…
                </div>
              ) : recentReturns.length === 0 ? (
                <div className="py-12 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 space-y-2">
                  <History className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm font-bold text-slate-900 dark:text-white">No Returns Recorded Yet</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Processed receipt refunds will appear here for auditing and credit-note review.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {recentReturns.map((ret) => (
                    <div
                      key={ret.id}
                      className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {ret.order_number}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            • {ret.customer_name || 'Walk-in Customer'}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            {ret.id.slice(0, 12)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {ret.reason || 'Customer Return'} • {ret.items_count} item line(s) • By {ret.performed_by}
                        </p>
                        {ret.created_at && (
                          <p className="text-[10px] text-slate-400">
                            {new Date(ret.created_at).toLocaleString()}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="sm:text-right">
                          <p className="font-black font-mono text-rose-600 dark:text-rose-400 ui-number text-sm">
                            -{formatCurrency(Number(ret.refund_amount))}
                          </p>
                          <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            {ret.refund_method} ({ret.payment_status})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            setActiveTab('process');
                            onOrderNumberInputChange(ret.order_number);
                            await onLookupOrder(ret.order_number);
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-sky-500 text-slate-700 dark:text-slate-200 font-bold text-[11px] cursor-pointer"
                        >
                          Inspect Order
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* PROCESS RETURN WORKSPACE */
            <>
              {/* RECEIPT SCANNER & LOOKUP BAR */}
              <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3">
                <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <QrCode className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      placeholder="Scan receipt QR/barcode or enter Order # (e.g. ORD-8801)"
                      value={orderNumberInput}
                      onChange={(e) => {
                        onOrderNumberInputChange(e.target.value);
                        if (returnError) onClearReturnError();
                      }}
                      className="w-full min-h-[44px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-3 py-2 text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setScannerOpen((prev) => !prev)}
                      className={`flex-1 sm:flex-none min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        scannerOpen
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-amber-500/70'
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                      <span>{scannerOpen ? 'Close Scanner' : 'Scan Receipt'}</span>
                    </button>

                    <button
                      type="submit"
                      disabled={lookupLoading || !orderNumberInput.trim()}
                      className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>{lookupLoading ? 'Looking up…' : 'Lookup'}</span>
                    </button>
                  </div>
                </form>

                {/* LIVE RETURN RECEIPT CAMERA / FILE SCANNER DRAWER */}
                {scannerOpen && (
                  <div className="p-3 sm:p-4 rounded-2xl bg-slate-900 border border-slate-800 text-slate-100 space-y-3">
                    <style>{`
                      @keyframes returnLaserSweep {
                        0% { top: 8%; opacity: 0.85; }
                        50% { top: 88%; opacity: 1; }
                        100% { top: 8%; opacity: 0.85; }
                      }
                      .animate-return-laser {
                        animation: returnLaserSweep 2s ease-in-out infinite;
                      }
                      #pos-return-qr-viewfinder,
                      #pos-return-qr-viewfinder__scan_region {
                        width: 100% !important;
                        height: 100% !important;
                        border: none !important;
                      }
                      #pos-return-qr-viewfinder video {
                        width: 100% !important;
                        height: 100% !important;
                        object-fit: cover !important;
                      }
                      #pos-return-qr-viewfinder #qr-shaded-region,
                      #pos-return-qr-viewfinder__dashboard,
                      #pos-return-qr-viewfinder__status_span {
                        display: none !important;
                      }
                    `}</style>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isCameraActive ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                          }`}
                        />
                        <span className="font-bold text-white">Return Receipt QR & Barcode Scanner</span>
                        <span className="text-[11px] text-slate-400 hidden sm:inline">
                          Supports e-receipt QR, returns portal QR, tax verify string & receipt barcodes
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSoundEnabled((s) => !s)}
                          className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                          title={soundEnabled ? 'Mute scanner beep' : 'Enable scanner beep'}
                        >
                          {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4" />}
                        </button>
                        {isCameraActive && (
                          <button
                            type="button"
                            onClick={toggleTorch}
                            className={`w-9 h-9 flex items-center justify-center rounded-xl border cursor-pointer ${
                              torchOn
                                ? 'bg-amber-500 text-slate-950 border-amber-400'
                                : 'bg-slate-800 text-slate-300 border-slate-700'
                            }`}
                            title="Toggle flashlight"
                          >
                            <Zap className="w-4 h-4" />
                          </button>
                        )}
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleFileUpload}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 text-amber-400" />
                          <span>Scan Receipt Photo</span>
                        </button>
                      </div>
                    </div>

                    <div className="relative w-full h-48 sm:h-56 bg-slate-950 rounded-xl border border-slate-800 overflow-hidden flex items-center justify-center">
                      <div id="pos-return-qr-viewfinder" className="w-full h-full" />
                      <div id="pos-return-qr-file-helper" className="hidden" />

                      {isCameraActive && (
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center z-10">
                          <div
                            className={`w-[80%] sm:w-[68%] h-[76%] border-2 rounded-xl relative overflow-hidden ${
                              scanFlash ? 'border-emerald-400 bg-emerald-500/20' : 'border-amber-400/80'
                            }`}
                          >
                            <div className="w-full h-0.5 bg-rose-500 shadow-[0_0_8px_#f43f5e] absolute left-0 animate-return-laser" />
                          </div>
                          <p className="text-[10px] font-bold text-slate-300 bg-slate-950/85 px-2.5 py-0.5 rounded-full mt-1.5 border border-slate-800">
                            Align Receipt QR or Barcode inside frame
                          </p>
                        </div>
                      )}

                      {!isCameraActive && !cameraError && (
                        <div className="absolute inset-0 z-20 bg-slate-950/90 flex flex-col items-center justify-center gap-2 p-4">
                          <VideoOff className="w-6 h-6 text-amber-400" />
                          <p className="text-xs font-semibold text-slate-200">Starting camera feed…</p>
                          <button
                            type="button"
                            onClick={() => void startCameraScan()}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>Activate Camera</span>
                          </button>
                        </div>
                      )}

                      {cameraError && (
                        <div className="absolute inset-0 z-20 bg-slate-950/95 flex flex-col items-center justify-center text-center gap-2 p-4">
                          <AlertCircle className="w-5 h-5 text-rose-400" />
                          <p className="text-xs text-slate-300 max-w-sm">{cameraError}</p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void startCameraScan()}
                              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                            >
                              Retry Camera
                            </button>
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
                            >
                              Upload Receipt Image
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {lastParsedScan && loadedOrder && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 text-[11px] text-sky-800 dark:text-sky-200">
                    <span>
                      Parsed receipt via <strong className="uppercase">{lastParsedScan.sourceType}</strong>:{' '}
                      <span className="font-mono font-bold">{lastParsedScan.orderLookup}</span>
                      {lastParsedScan.verifyCode ? ` (Verify: ${lastParsedScan.verifyCode})` : ''}
                    </span>
                  </div>
                )}
              </div>

              {/* ERROR BANNER */}
              {returnError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="flex-1">{returnError}</span>
                </div>
              )}

              {/* LOADED RECEIPT WORKSPACE OR RECENT SALES PICKER */}
              {!loadedOrder ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Receipt className="w-3.5 h-3.5 text-sky-500" />
                      <span>Recent Completed Receipts (Tap to Load)</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => void fetchRecentSales(orderNumberInput)}
                      className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${recentSalesLoading ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>

                  {recentSalesLoading && recentSales.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      Loading recent sales receipts…
                    </div>
                  ) : filteredRecentSales.length === 0 ? (
                    <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 space-y-1.5">
                      <FileText className="w-7 h-7 text-slate-400 mx-auto" />
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        No matching receipts found
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Enter a receipt number above or tap "Scan Receipt" to read a QR code or barcode.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {filteredRecentSales.map((sale) => {
                        const isFullyRefunded = sale.payment_status === 'Refunded';
                        const isPartial = sale.payment_status === 'Partially Refunded';
                        return (
                          <button
                            key={sale.id}
                            type="button"
                            onClick={() => {
                              onOrderNumberInputChange(sale.order_number);
                              onClearReturnError();
                              void onLookupOrder(sale.order_number);
                            }}
                            className="p-3.5 rounded-2xl text-left bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-500 transition-all cursor-pointer flex flex-col justify-between gap-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-mono font-bold text-xs text-slate-900 dark:text-white truncate">
                                  {sale.order_number}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {sale.customer_name || 'Walk-in Customer'}
                                </p>
                              </div>
                              <span
                                className={`text-[10px] font-bold shrink-0 ${
                                  isFullyRefunded
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : isPartial
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {sale.payment_status}
                              </span>
                            </div>

                            <div className="flex items-end justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-700/70">
                              <div className="text-[10px] text-slate-400">
                                <span>{sale.items_count} item(s)</span>
                                {sale.payment_method && <span> • {sale.payment_method}</span>}
                                {sale.created_at && (
                                  <span className="block">
                                    {new Date(sale.created_at).toLocaleDateString()}
                                  </span>
                                )}
                              </div>
                              <span className="font-black font-mono text-sm text-sky-600 dark:text-sky-400 ui-number">
                                {formatCurrency(Number(sale.total_amount))}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* LEFT COLUMN: RECEIPT HEADER & LINE ITEMS */}
                  <div className="lg:col-span-7 space-y-3">
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-black font-mono text-slate-900 dark:text-white">
                              {loadedOrder.orderNumber}
                            </span>
                            <span
                              className={`text-[11px] font-bold ${
                                loadedOrder.paymentStatus === 'Refunded'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : loadedOrder.paymentStatus === 'Partially Refunded'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {loadedOrder.paymentStatus}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {loadedOrder.customerName} • {loadedOrder.locationName} •{' '}
                            {new Date(loadedOrder.createdAt).toLocaleString()}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Original Tender:{' '}
                            <span className="font-bold text-slate-700 dark:text-slate-200">
                              {loadedOrder.paymentMethod}
                            </span>
                            {loadedOrder.cashierName ? ` • Cashier: ${loadedOrder.cashierName}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right mr-1">
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">Original Total</p>
                            <p className="text-base font-black font-mono text-sky-600 dark:text-sky-400 ui-number">
                              {formatCurrency(loadedOrder.totalAmount)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={onClearLoadedOrder}
                            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            title="Pick another receipt"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>Change</span>
                          </button>
                        </div>
                      </div>

                      {loadedOrder.priorReturns.length > 0 && (
                        <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-amber-700 dark:text-amber-300 font-bold flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5" />
                              Prior Refunds: {formatCurrency(loadedOrder.totalRefunded)} ({loadedOrder.priorReturns.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowPriorReturns((prev) => !prev)}
                              className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              {showPriorReturns ? 'Hide History' : 'View History'}
                            </button>
                          </div>
                          {showPriorReturns && (
                            <div className="space-y-1.5">
                              {loadedOrder.priorReturns.map((pr) => (
                                <div
                                  key={pr.id}
                                  className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0">
                                    <span className="font-bold text-slate-800 dark:text-slate-200">
                                      {pr.refund_method}
                                    </span>{' '}
                                    <span className="text-slate-500 dark:text-slate-400">
                                      • {pr.reason || 'Return'} • {pr.performed_by}
                                    </span>
                                  </div>
                                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400 ui-number shrink-0">
                                    -{formatCurrency(Number(pr.refund_amount))}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* LINE ITEMS SELECTION LIST */}
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                          Select Items & Quantities to Return
                        </p>
                        {totalRemainingUnits > 0 && (
                          <div className="flex items-center gap-2">
                            {selectedUnitsCount > 0 && (
                              <button
                                type="button"
                                onClick={onClearReturnSelection}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={onReturnAllRemaining}
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-sky-600/10 hover:bg-sky-600/20 text-sky-700 dark:text-sky-300 border border-sky-500/30 text-[11px] font-bold cursor-pointer"
                            >
                              Return All Remaining ({totalRemainingUnits})
                            </button>
                          </div>
                        )}
                      </div>

                      {totalRemainingUnits === 0 && (
                        <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 font-semibold">
                          All items from this receipt have already been returned and refunded.
                        </div>
                      )}

                      <div className="space-y-2 max-h-[42dvh] overflow-y-auto pr-0.5">
                        {loadedOrder.items.map((item) => {
                          const currentQty = returnItemsState[item.variantId]?.qty || 0;
                          const isDisabled = item.remainingQty <= 0;

                          return (
                            <div
                              key={item.variantId}
                              className={`p-3 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                currentQty > 0
                                  ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-700'
                                  : isDisabled
                                    ? 'bg-slate-100/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-65'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <div className="flex-1 min-w-0 space-y-0.5">
                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {item.productName}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {item.variantName} • <span className="font-mono">{item.sku}</span>
                                </p>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300 ui-number">
                                  <span>Unit: {formatCurrency(item.unitPrice)}</span>
                                  <span>Bought: {item.purchasedQty}</span>
                                  {item.returnedQty > 0 && (
                                    <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                      Returned: {item.returnedQty}
                                    </span>
                                  )}
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    Returnable: {item.remainingQty}
                                  </span>
                                </div>
                              </div>

                              {isDisabled ? (
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                                  Fully Returned
                                </span>
                              ) : (
                                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                                  <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-0.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onChangeReturnItemQty(item.variantId, Math.max(0, currentQty - 1))
                                      }
                                      disabled={currentQty <= 0}
                                      aria-label={`Decrease return quantity for ${item.productName}`}
                                      className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="w-9 text-center text-xs font-black font-mono text-slate-900 dark:text-white ui-number">
                                      {currentQty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onChangeReturnItemQty(
                                          item.variantId,
                                          Math.min(item.remainingQty, currentQty + 1)
                                        )
                                      }
                                      disabled={currentQty >= item.remainingQty}
                                      aria-label={`Increase return quantity for ${item.productName}`}
                                      className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                  {item.remainingQty > 1 && currentQty < item.remainingQty && (
                                    <button
                                      type="button"
                                      onClick={() => onChangeReturnItemQty(item.variantId, item.remainingQty)}
                                      className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:border-sky-500 cursor-pointer"
                                    >
                                      Max
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* RIGHT COLUMN: REASON, REFUND TENDER & SERVER CONFIRMATION */}
                  <div className="lg:col-span-5 space-y-3">
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-4">
                      {/* REASON PRESETS & CONDITION NOTE */}
                      <div className="space-y-2">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                          Return Reason
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {RETURN_REASON_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setReasonCategory(preset)}
                              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-[11px] font-bold text-left truncate transition-colors cursor-pointer ${
                                reasonCategory === preset
                                  ? 'bg-sky-600 text-white border-sky-500'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          maxLength={240}
                          value={reasonNotes}
                          onChange={(e) => setReasonNotes(e.target.value)}
                          placeholder="Optional inspection note (e.g. unopened seal, packaging intact)"
                          className="w-full min-h-[42px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                        />
                      </div>

                      {/* REFUND METHOD */}
                      <div className="space-y-2">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                          Refund Method
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              { id: 'Cash', label: 'Cash', icon: Banknote },
                              { id: 'Credit Card', label: 'Card', icon: CreditCard },
                              { id: 'Mobile Money', label: 'MoMo', icon: Smartphone },
                            ] as const
                          ).map((opt) => {
                            const Icon = opt.icon;
                            const active = refundMethod === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => onChangeRefundMethod(opt.id)}
                                className={`min-h-[48px] p-2 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                                  active
                                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs'
                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                                }`}
                              >
                                <Icon className="w-4 h-4" />
                                <span className="text-[11px]">{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {refundMethod === 'Cash' && (
                          <p
                            className={`text-[11px] p-2.5 rounded-xl border font-semibold ${
                              isShiftOpen
                                ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/60 text-sky-700 dark:text-sky-300'
                                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {isShiftOpen
                              ? 'Active register shift is open: Cash refund will automatically reconcile your expected drawer cash.'
                              : 'Register shift is currently closed. Consider opening a shift first if dispensing physical cash.'}
                          </p>
                        )}
                      </div>

                      {/* SUMMARY & SERVER AUTHORITY NOTICE */}
                      <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-500 dark:text-slate-400">Selected Items</span>
                          <span className="font-bold text-slate-900 dark:text-white ui-number">
                            {selectedLinesCount} line(s) • {selectedUnitsCount} unit(s)
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500 dark:text-slate-400">Max Refundable Balance</span>
                          <span className="font-bold font-mono text-slate-900 dark:text-white ui-number">
                            {formatCurrency(loadedOrder.remainingRefundable)}
                          </span>
                        </div>
                        <div className="flex items-start gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-amber-800 dark:text-amber-300">
                          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                          <span>{serverAuthorityNotice}</span>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                        <PackageCheck className="w-4 h-4 shrink-0" />
                        <span>Returned units automatically post a verified inventory restock ledger entry.</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleSubmitReturnClick()}
                        disabled={returnSubmitting || selectedUnitsCount <= 0 || totalRemainingUnits === 0}
                        className="w-full min-h-[48px] py-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-45 text-white rounded-xl text-xs sm:text-sm font-extrabold transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-2"
                      >
                        <RotateCcw className={`w-4 h-4 ${returnSubmitting ? 'animate-spin' : ''}`} />
                        <span>
                          {returnSubmitting
                            ? 'Processing Server Return…'
                            : `Confirm Return (${selectedUnitsCount} unit${selectedUnitsCount === 1 ? '' : 's'})`}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
