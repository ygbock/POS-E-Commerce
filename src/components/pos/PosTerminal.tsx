import React, { useState, useEffect } from 'react';
import {
  Search,
  Barcode,
  Camera,
  Plus,
  Minus,
  Trash2,
  Pause,
  Play,
  User,
  UserPlus,
  CreditCard,
  Banknote,
  Smartphone,
  Wallet,
  Receipt,
  RotateCcw,
  Tag,
  CheckCircle2,
  X,
  Calculator,
  Store,
  Layers,
  Sparkles,
  ArrowRight,
  Clock,
  ShieldCheck,
  ShoppingBag,
  Filter,
  Lock,
  ShieldAlert,
  Zap,
  Wifi,
  WifiOff,
  RefreshCw,
  AlertCircle,
  Package,
} from 'lucide-react';
import { useCommerce } from '../../context/CommerceContext';
import { Product, PaymentMethod, PaymentRecord, Order, Customer, CartItem } from '../../types';
import { ReceiptModal } from './ReceiptModal';
import { ShiftModal } from './ShiftModal';
import { PriceOverrideModal } from './PriceOverrideModal';
import { CashMovementModal } from './CashMovementModal';
import { QuickSaleView } from './QuickSaleView';
import { BarcodeQrScannerModal } from './BarcodeQrScannerModal';
import {
  ReturnRefundModal,
  LoadedReturnOrder,
  CompletedReturnReceipt,
  NormalizedReturnOrderItem,
} from './ReturnRefundModal';
import { syncService, NetworkState } from '../../services/syncService';
import { authClient } from '../../services/authClient';
import { parseReturnReceiptCode } from '../../utils/returnReceiptParser';
import { Modal } from '../ui/Modal';
import { usePosKeyboardShortcuts } from '../../hooks/usePosKeyboardShortcuts';

const RETURN_SERVER_AUTHORITY_NOTICE =
  'Refund amount, return eligibility, inventory restoration, payment state, and cash-session reconciliation are calculated by the server.';

export const PosTerminal: React.FC = () => {
  const {
    products,
    serverPosProducts,
    posCart,
    addToPosCart,
    updatePosCartItemQty,
    updatePosCartItemDiscount,
    updatePosCartItemPriceAndDiscount,
    removeFromPosCart,
    clearPosCart,
    selectedPosCustomer,
    setSelectedPosCustomer,
    customers,
    addCustomer,
    heldCarts,
    holdCurrentPosCart,
    resumeHeldPosCart,
    removeHeldPosCart,
    processPosCheckout,
    posShift,
    refreshPosState,
    currentLocation,
    currentLocationId,
    convertCurrency,
    currentCurrency,
    formatCurrency,
    formatDisplayAmount,
    getLocationStockForVariant,
    orders,
  } = useCommerce();

  const catalogProducts = serverPosProducts !== null ? serverPosProducts : products;
  const isShiftOpen = posShift.status === 'Open' && Boolean(posShift.id) && posShift.id !== 'shift-downtown-042';

  // Mobile (< md) 3-pane switcher ('catalog' vs 'cart')
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');
  const [posMode, setPosMode] = useState<'standard' | 'quick_sale'>('standard');

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [selectedProductForVariant, setSelectedProductForVariant] = useState<Product | null>(null);

  // Scan Toast feedback state
  const [scanToast, setScanToast] = useState<string | null>(null);
  const [scanFlash, setScanFlash] = useState<boolean>(false);

  // Modals & UI States
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [showHeldModal, setShowHeldModal] = useState(false);
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [showCashMovementModal, setShowCashMovementModal] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [selectedOverrideItem, setSelectedOverrideItem] = useState<CartItem | null>(null);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [appliedPromoCode, setAppliedPromoCode] = useState('');

  // Quick Add Customer Form State
  const [newCustomerForm, setNewCustomerForm] = useState({
    name: '',
    phone: '',
    email: '',
    tier: 'Bronze' as 'Bronze' | 'Silver' | 'Gold' | 'VIP',
    customerGroup: 'Retail' as 'Retail' | 'Wholesale' | 'Corporate' | 'VIP Member',
  });

  // Payment Form States inside Checkout Modal
  const [primaryPaymentMethod, setPrimaryPaymentMethod] = useState<PaymentMethod>('Cash');
  const [tenderCashAmount, setTenderCashAmount] = useState<string>('');
  const [isSplitPayment, setIsSplitPayment] = useState<boolean>(false);
  const [splitCash, setSplitCash] = useState<string>('0');
  const [splitCard, setSplitCard] = useState<string>('0');
  const [splitMobile, setSplitMobile] = useState<string>('0');

  // Return Form State
  const [returnOrderNumber, setReturnOrderNumber] = useState('');
  const [foundReturnOrder, setFoundReturnOrder] = useState<LoadedReturnOrder | null>(null);
  const [returnItemsState, setReturnItemsState] = useState<{ [variantId: string]: { qty: number } }>({});
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returnRefundMethod, setReturnRefundMethod] = useState<'Cash' | 'Credit Card' | 'Mobile Money'>('Cash');
  const [returnSubmitting, setReturnSubmitting] = useState(false);
  const [returnLookupLoading, setReturnLookupLoading] = useState(false);
  const [completedReturn, setCompletedReturn] = useState<CompletedReturnReceipt | null>(null);

  const categories = React.useMemo(() => {
    const dynamicCats = Array.from(
      new Set(catalogProducts.filter((p) => p.status === 'active' && p.category).map((p) => p.category))
    );
    return ['All', ...dynamicCats];
  }, [catalogProducts]);

  const [networkState, setNetworkState] = useState<NetworkState>('online');
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [isMockOffline, setIsMockOffline] = useState<boolean>(syncService.isMockingOffline());

  useEffect(() => {
    void refreshPosState();
  }, []);

  useEffect(() => {
    const unsubscribe = syncService.subscribe((state, count) => {
      setNetworkState(state);
      setPendingCount(count);
      setIsMockOffline(syncService.isMockingOffline());
    });
    return unsubscribe;
  }, []);

  // Calculations
  let cartSubtotal = 0;
  let cartTax = 0;
  let cartTotalItemCount = 0;

  posCart.forEach((item) => {
    const lineTotal = item.price * item.quantity * (1 - (item.discountPercentage || 0) / 100);
    cartSubtotal += lineTotal;
    cartTax += lineTotal * (item.taxRate / 100);
    cartTotalItemCount += item.quantity;
  });

  const cartTotal = cartSubtotal + cartTax;

  // Filtered Products
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredProducts = catalogProducts.filter((p) => {
    const matchesCategory = selectedCategory === 'All' || p.category === selectedCategory;
    const matchesSearch =
      !normalizedSearch ||
      p.name.toLowerCase().includes(normalizedSearch) ||
      p.variants.some(
        (v) =>
          v.sku.toLowerCase().includes(normalizedSearch) ||
          (v.barcode && v.barcode.toLowerCase().includes(normalizedSearch))
      );
    return matchesCategory && matchesSearch && p.status === 'active';
  });

  const triggerScanToast = (msg: string, isSuccess = true) => {
    setScanToast(msg);
    if (isSuccess) {
      setScanFlash(true);
      setTimeout(() => {
        setScanFlash(false);
      }, 700);
    }
    setTimeout(() => {
      setScanToast(null);
    }, 3000);
  };

  // Fast Barcode & QR Code Lookup (Supports products, customers, and orders)
  const handleBarcodeOrQrScan = (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;

    // 1. Product Barcode / SKU match
    for (const prod of catalogProducts) {
      for (const variant of prod.variants) {
        if (
          (variant.barcode && variant.barcode.toUpperCase() === trimmed.toUpperCase()) ||
          variant.sku.toUpperCase() === trimmed.toUpperCase() ||
          prod.id.toUpperCase() === trimmed.toUpperCase()
        ) {
          addToPosCart(prod, variant);
          triggerScanToast(`Added item: ${prod.name} (${variant.name})`);
          setBarcodeInput('');
          setSearchTerm('');
          return;
        }
      }
    }

    // 2. Customer ID / Loyalty QR match
    const matchedCustomer = customers.find(
      (c) => c.id.toUpperCase() === trimmed.toUpperCase() || c.email.toLowerCase() === trimmed.toLowerCase()
    );
    if (matchedCustomer) {
      setSelectedPosCustomer(matchedCustomer);
      triggerScanToast(`Attached customer: ${matchedCustomer.name}`);
      setBarcodeInput('');
      setSearchTerm('');
      return;
    }

    // 3. Order Receipt QR / Returns QR match
    const parsedReceipt = parseReturnReceiptCode(trimmed, 'scanner');
    if (
      parsedReceipt &&
      (parsedReceipt.sourceType === 'qr-url' ||
        parsedReceipt.sourceType === 'tax-verify' ||
        parsedReceipt.sourceType === 'qr-json')
    ) {
      setReturnOrderNumber(parsedReceipt.orderLookup);
      setShowReturnModal(true);
      void handleSearchReturnOrder(parsedReceipt.orderLookup);
      triggerScanToast(`Opening Return Lookup for ${parsedReceipt.orderLookup}`);
      setBarcodeInput('');
      setSearchTerm('');
      return;
    }

    const matchedOrder = orders.find(
      (o) => o.id.toUpperCase() === trimmed.toUpperCase() || o.orderNumber.toUpperCase() === trimmed.toUpperCase()
    );
    if (matchedOrder) {
      setCompletedOrder(matchedOrder);
      triggerScanToast(`Opened Order #${matchedOrder.orderNumber}`);
      setBarcodeInput('');
      setSearchTerm('');
      return;
    }

    triggerScanToast(`No product, customer, or order match for: ${trimmed}`, false);
    setBarcodeInput('');
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchTerm.trim() || barcodeInput.trim();
    if (!query) return;
    handleBarcodeOrQrScan(query);
  };

  // Quick Add Customer Handler
  const handleCreateQuickCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerForm.name.trim()) return;

    const newCust: Customer = {
      id: `CUST-${Date.now().toString().slice(-4)}`,
      name: newCustomerForm.name.trim(),
      email: newCustomerForm.email.trim() || `${newCustomerForm.name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
      phone: newCustomerForm.phone.trim() || '+1 (555) 000-0000',
      tier: newCustomerForm.tier,
      loyaltyPoints: 0,
      storeCreditBalance: 0,
      creditLimit: 1000,
      totalSpent: 0,
      ordersCount: 0,
      addresses: [],
      customerGroup: newCustomerForm.customerGroup,
      registeredAt: new Date().toISOString(),
    };

    addCustomer(newCust);
    setSelectedPosCustomer(newCust);
    triggerScanToast(`Customer "${newCust.name}" added & attached!`);
    setShowAddCustomerModal(false);
    setNewCustomerForm({
      name: '',
      phone: '',
      email: '',
      tier: 'Bronze',
      customerGroup: 'Retail',
    });
  };

  // Quick product click handler
  const handleProductCardClick = (product: Product) => {
    if (product.variants.length === 1) {
      addToPosCart(product, product.variants[0]);
      triggerScanToast(`Added: ${product.name}`);
    } else {
      setSelectedProductForVariant(product);
    }
  };

  const dueDisplayTotal = Math.round(convertCurrency(cartTotal) * 100) / 100;
  const parsedTenderDisplay = parseFloat(tenderCashAmount) || 0;
  const currencyRate = currentCurrency?.rate && currentCurrency.rate > 0 ? currentCurrency.rate : 1;

  // Open Checkout Modal
  const openCheckout = () => {
    if (posCart.length === 0) return;
    setCheckoutError(null);
    setTenderCashAmount(dueDisplayTotal.toFixed(2));
    setSplitCash((dueDisplayTotal / 2).toFixed(2));
    setSplitCard((dueDisplayTotal / 2).toFixed(2));
    setShowCheckoutModal(true);
  };

  // Quick Tender Cash Preset buttons
  const setExactTenderCash = () => {
    setTenderCashAmount(dueDisplayTotal.toFixed(2));
  };

  const setTenderPreset = (val: number) => {
    setTenderCashAmount(val.toFixed(2));
  };

  // Execute Checkout
  const handleExecuteCheckout = async () => {
    const payments: PaymentRecord[] = [];
    const now = new Date().toISOString();

    if (!isSplitPayment) {
      const cashTenderBase =
        primaryPaymentMethod === 'Cash' && parsedTenderDisplay > 0
          ? Math.max(cartTotal, Math.round((parsedTenderDisplay / currencyRate) * 100) / 100)
          : cartTotal;
      payments.push({
        method: primaryPaymentMethod,
        amount: cashTenderBase,
        reference: primaryPaymentMethod === 'Credit Card' ? 'POS-CHIP-EMV' : primaryPaymentMethod === 'Mobile Money' ? 'M-PESA-TX' : undefined,
        timestamp: now,
      });
    } else {
      const c = Math.round(((parseFloat(splitCash) || 0) / currencyRate) * 100) / 100;
      const cd = Math.round(((parseFloat(splitCard) || 0) / currencyRate) * 100) / 100;
      const m = Math.round(((parseFloat(splitMobile) || 0) / currencyRate) * 100) / 100;
      if (c > 0) payments.push({ method: 'Cash', amount: c, timestamp: now });
      if (cd > 0) payments.push({ method: 'Credit Card', amount: cd, reference: 'SPLIT-CARD', timestamp: now });
      if (m > 0) payments.push({ method: 'Mobile Money', amount: m, reference: 'SPLIT-MOMO', timestamp: now });
    }

    try {
      setCheckoutError(null);
      const order = await processPosCheckout(payments, appliedPromoCode);
      setShowCheckoutModal(false);
      setAppliedPromoCode('');
      setCompletedOrder(order);
    } catch (err: any) {
      const errMsg = err?.message || String(err) || 'Checkout failed';
      setCheckoutError(errMsg);
      triggerScanToast(`Checkout failed: ${errMsg}`, false);
    }
  };

  // Return/refund is server-authoritative. The client only selects the sale and requested quantities.
  const handleSearchReturnOrder = async (lookupInput?: string) => {
    setReturnError(null);
    setCompletedReturn(null);
    const orderNumber = (typeof lookupInput === 'string' ? lookupInput : returnOrderNumber).trim();
    if (!orderNumber) return;

    setReturnLookupLoading(true);
    try {
      const response = await fetch(`/api/pos/sales/${encodeURIComponent(orderNumber)}`, {
        headers: {
          Accept: 'application/json',
          ...authClient.getAuthHeaders(),
        },
        credentials: 'include',
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.order) {
        throw new Error(body?.error?.message || 'Order not found. Please verify the order number on the receipt.');
      }

      const rawItems = Array.isArray(body.items) ? body.items : [];
      const returnedQuantitiesMap: Record<string, string> = body.returnedQuantities || {};
      const itemByVariant = new Map<string, NormalizedReturnOrderItem>();

      for (const raw of rawItems) {
        const variantId = String(raw.variant_id || raw.variantId || '');
        if (!variantId) continue;
        const rawPurchased = Math.max(0, Math.round(Number(raw.quantity || 0)));
        const rawLineTotal = Number(raw.total_amount ?? raw.totalAmount ?? 0);
        const rawUnitPrice = Number(raw.unit_price ?? raw.price ?? 0);
        const existing = itemByVariant.get(variantId);

        if (existing) {
          existing.purchasedQty += rawPurchased;
          existing.lineTotal += rawLineTotal;
          const returnedQty = Math.max(
            0,
            Math.round(Number(returnedQuantitiesMap[variantId] ?? raw.returned_quantity ?? existing.returnedQty))
          );
          existing.returnedQty = returnedQty;
          existing.remainingQty = Math.max(0, existing.purchasedQty - returnedQty);
        } else {
          const returnedQty = Math.max(
            0,
            Math.round(Number(returnedQuantitiesMap[variantId] ?? raw.returned_quantity ?? 0))
          );
          itemByVariant.set(variantId, {
            variantId,
            productName: String(raw.product_name || raw.productName || 'Item'),
            variantName: String(raw.variant_name || raw.variantName || ''),
            sku: String(raw.sku || ''),
            unitPrice: rawUnitPrice,
            purchasedQty: rawPurchased,
            returnedQty,
            remainingQty: Math.max(
              0,
              raw.remaining_quantity !== undefined
                ? Math.round(Number(raw.remaining_quantity))
                : rawPurchased - returnedQty
            ),
            lineTotal: rawLineTotal,
          });
        }
      }

      const normalizedItems = Array.from(itemByVariant.values());
      const paymentMethodRaw = String(body.payment?.payment_method || 'Cash');
      if (paymentMethodRaw === 'Credit Card' || paymentMethodRaw === 'Mobile Money' || paymentMethodRaw === 'Cash') {
        setReturnRefundMethod(paymentMethodRaw);
      } else {
        setReturnRefundMethod('Cash');
      }

      const loaded: LoadedReturnOrder = {
        id: String(body.order.id),
        orderNumber: String(body.order.order_number || body.order.orderNumber || orderNumber),
        createdAt: String(body.order.created_at || body.order.createdAt || new Date().toISOString()),
        customerName: String(body.order.customer_name || body.order.customerName || 'Walk-in Customer'),
        locationName: String(body.order.location_name || body.order.locationName || currentLocation?.name || 'Store'),
        cashierName: body.order.cashier_name || undefined,
        totalAmount: Number(body.order.total_amount ?? body.order.totalAmount ?? 0),
        subtotal: Number(body.order.subtotal ?? 0),
        discountAmount: Number(body.order.discount_amount ?? 0),
        taxAmount: Number(body.order.tax_amount ?? 0),
        paymentMethod: paymentMethodRaw,
        paymentStatus: String(body.order.payment_status || body.order.paymentStatus || 'Paid'),
        status: String(body.order.status || 'Completed'),
        totalRefunded: Number(body.totalRefunded ?? 0),
        remainingRefundable: Number(body.remainingRefundable ?? body.order.total_amount ?? 0),
        items: normalizedItems,
        priorReturns: Array.isArray(body.returns) ? body.returns : [],
      };

      setFoundReturnOrder(loaded);
      const init: { [variantId: string]: { qty: number } } = {};
      normalizedItems.forEach((item) => {
        init[item.variantId] = { qty: 0 };
      });
      setReturnItemsState(init);
    } catch (error) {
      setFoundReturnOrder(null);
      const message = error instanceof Error ? error.message : 'Unable to load the sale.';
      setReturnError(message);
      triggerScanToast(message, false);
    } finally {
      setReturnLookupLoading(false);
    }
  };

  const handleConfirmReturn = async (reasonText?: string) => {
    if (!foundReturnOrder || returnSubmitting) return;
    setReturnError(null);
    const itemsToReturn = (Object.entries(returnItemsState) as [string, { qty: number }][])
      .filter(([_, data]) => data.qty > 0)
      .map(([variantId, data]) => ({
        variant_id: variantId,
        quantity: String(data.qty),
      }));

    if (itemsToReturn.length === 0) {
      setReturnError('Please select at least 1 item and quantity to return.');
      triggerScanToast('Please select at least 1 item and quantity to return.', false);
      return;
    }

    setReturnSubmitting(true);
    try {
      const response = await fetch('/api/pos/returns', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...authClient.getAuthHeaders(),
          'Idempotency-Key': crypto.randomUUID(),
        },
        credentials: 'include',
        body: JSON.stringify({
          orderId: foundReturnOrder.id,
          refundMethod: returnRefundMethod,
          reason: (reasonText || 'Customer Return').trim(),
          returnItems: itemsToReturn,
          sessionId: isShiftOpen ? posShift.id : undefined,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.returnRecord) {
        throw new Error(body?.error?.message || 'Unable to process the return.');
      }

      const refundAmount = body.returnRecord.refund_amount;
      triggerScanToast(`Return processed. Refund: ${formatCurrency(Number(refundAmount))}`);

      const itemMetaByVariant = new Map<string, NormalizedReturnOrderItem>(
        foundReturnOrder.items.map((it) => [it.variantId, it])
      );
      const enrichedReturnedItems = (Array.isArray(body.items) ? body.items : []).map((ri: any) => {
        const meta = itemMetaByVariant.get(ri.variant_id);
        return {
          ...ri,
          productName: meta?.productName,
          variantName: meta?.variantName,
          sku: meta?.sku,
        };
      });

      setCompletedReturn({
        returnRecord: body.returnRecord,
        items: enrichedReturnedItems,
        orderNumber: foundReturnOrder.orderNumber,
        customerName: foundReturnOrder.customerName,
        locationName: foundReturnOrder.locationName,
      });
      setFoundReturnOrder(null);
      setReturnOrderNumber('');
      setReturnItemsState({});
      await refreshPosState();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to process the return.';
      setReturnError(message);
      triggerScanToast(`Return failed: ${message}`, false);
    } finally {
      setReturnSubmitting(false);
    }
  };

  // Centralized POS Keyboard Shortcuts
  usePosKeyboardShortcuts({
    onFocusSearch: () => {
      const el = document.getElementById('input-pos-unified-search');
      if (el) {
        el.focus();
        if (el instanceof HTMLInputElement) el.select();
      }
    },
    onFocusCustomer: () => {
      const el = document.getElementById('select-pos-customer');
      if (el) {
        el.focus();
      } else {
        setShowAddCustomerModal(true);
      }
    },
    onToggleCart: () => {
      setMobileTab((prev) => (prev === 'catalog' ? 'cart' : 'catalog'));
    },
    onOpenReturns: () => {
      setShowReturnModal(true);
    },
    onHoldCart: () => {
      if (posCart.length > 0) {
        const note = prompt('Enter a note for held cart (optional):') || undefined;
        holdCurrentPosCart(note);
        triggerScanToast('Current cart suspended and placed in held queue');
      }
    },
    onOpenTender: () => {
      openCheckout();
    },
    onOpenShift: () => {
      setShowShiftModal(true);
    },
    onEscape: () => {
      if (searchTerm) {
        setSearchTerm('');
      } else if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
  });

  if (posMode === 'quick_sale') {
    return (
      <div className="min-h-[calc(100dvh-10.5rem)] md:h-[calc(100dvh-8.5rem)] lg:h-[calc(100dvh-9rem)] md:min-h-[560px]">
        <QuickSaleView
          onSwitchToStandard={() => setPosMode('standard')}
          onOpenReceipt={(order) => setCompletedOrder(order)}
          onOpenShift={() => setShowShiftModal(true)}
          onOpenCashMovement={() => setShowCashMovementModal(true)}
        />
        <ReceiptModal order={completedOrder} onClose={() => setCompletedOrder(null)} />
        <ShiftModal isOpen={showShiftModal} onClose={() => setShowShiftModal(false)} />
        <CashMovementModal isOpen={showCashMovementModal} onClose={() => setShowCashMovementModal(false)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-[calc(100dvh-10.5rem)] md:h-[calc(100dvh-8.5rem)] lg:h-[calc(100dvh-9rem)] md:min-h-[560px] gap-2.5 sm:gap-3">
      
      {/* 1. COMPACT REGISTER COMMAND HEADER */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl p-3 sm:p-4 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col gap-2.5 shrink-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          {/* Branch & Register Info (Clean unboxed metadata) */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center font-bold shrink-0">
              <Store className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight">
                  POS Register #01
                </h2>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span
                  className={`text-[11px] font-bold whitespace-nowrap ${
                    isShiftOpen
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {isShiftOpen ? 'Open' : 'Closed'} Shift
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                <strong className="text-slate-700 dark:text-slate-200 font-semibold">{currentLocation.name}</strong>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span>Cashier: <strong className="text-slate-700 dark:text-slate-200 font-semibold">{posShift.cashierName || 'Unassigned'}</strong></span>
              </p>
            </div>
          </div>

          {/* Offline / Synchronization Status Indicator */}
          <div className="flex items-center justify-between sm:justify-end gap-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {isMockOffline ? (
                <span className="flex items-center text-amber-600 dark:text-amber-400 font-bold gap-1.5 whitespace-nowrap">
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  <span>Simulated Offline</span>
                </span>
              ) : networkState === 'offline' ? (
                <span className="flex items-center text-rose-600 dark:text-rose-400 font-bold gap-1.5 whitespace-nowrap">
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  <span>Offline</span>
                </span>
              ) : networkState === 'syncing' ? (
                <span className="flex items-center text-sky-600 dark:text-sky-400 font-bold gap-1.5 whitespace-nowrap">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="ui-number">Syncing ({pendingCount})</span>
                </span>
              ) : networkState === 'synced' ? (
                <span className="flex items-center text-emerald-600 dark:text-emerald-400 font-bold gap-1.5 whitespace-nowrap">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Synced</span>
                </span>
              ) : networkState === 'sync_failed' ? (
                <span className="flex items-center text-amber-600 dark:text-amber-400 font-bold gap-1.5 whitespace-nowrap">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span className="ui-number">Sync Failed ({pendingCount})</span>
                </span>
              ) : (
                <span className="flex items-center text-emerald-600 dark:text-emerald-400 font-bold gap-1.5 whitespace-nowrap">
                  <Wifi className="w-3.5 h-3.5 shrink-0" />
                  <span>Online</span>
                </span>
              )}

              {pendingCount > 0 && networkState !== 'syncing' && networkState !== 'offline' && (
                <button
                  type="button"
                  onClick={() => syncService.sync()}
                  className="px-2 py-1 bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Sync Now
                </button>
              )}
            </div>

            <label className="pl-2.5 border-l border-slate-200 dark:border-slate-700 flex items-center gap-1.5 cursor-pointer select-none min-h-[28px] shrink-0">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">Simulate Offline</span>
              <input
                type="checkbox"
                checked={isMockOffline}
                onChange={(e) => {
                  const val = e.target.checked;
                  setIsMockOffline(val);
                  syncService.setMockOffline(val);
                }}
                className="w-4 h-4 rounded bg-slate-200 border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Action Controls - Single Scrollable Toolbar Row on Mobile, Wrapping Flex on Tablet & Desktop */}
        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pt-0.5">
          <button
            type="button"
            onClick={() => setPosMode('quick_sale')}
            className="shrink-0 px-3 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer min-h-[40px] whitespace-nowrap"
            title="Switch to Tablet & Express Quick Sale Mode"
          >
            <Zap className="w-3.5 h-3.5 fill-slate-950 shrink-0" />
            <span className="hidden sm:inline">Tablet Quick Sale</span>
            <span className="sm:hidden">Quick Sale</span>
          </button>

          {heldCarts.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHeldModal(true)}
              className="shrink-0 px-3 py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-h-[40px] whitespace-nowrap ui-number"
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>Held ({heldCarts.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const targetOrder = completedOrder || orders.find(o => o.source === 'POS') || orders[0] || {
                id: 'ORD-DEMO-99',
                orderNumber: 'POS-88421',
                source: 'POS',
                channel: 'Main Retail Register #01',
                locationId: currentLocationId,
                locationName: currentLocation.name,
                customerName: 'Astra Vance',
                customerEmail: 'astra.vance@example.com',
                customerTier: 'VIP',
                fulfillmentMethod: 'POS Walk-in',
                items: [
                  {
                    productId: 'p1',
                    variantId: 'v1',
                    productName: 'Aero-Mesh Ergonomic Desk Chair',
                    variantName: 'Obsidian Black',
                    sku: 'CHAIR-AERO-BLK',
                    price: 249.99,
                    costPrice: 120,
                    quantity: 1,
                    taxRate: 10,
                    unit: 'pcs'
                  },
                  {
                    productId: 'p2',
                    variantId: 'v2',
                    productName: 'Precision Mechanical Keyboard',
                    variantName: 'Tactile Switches',
                    sku: 'KEY-MECH-TAC',
                    price: 89.50,
                    costPrice: 40,
                    quantity: 2,
                    discountPercentage: 10,
                    taxRate: 10,
                    unit: 'pcs'
                  }
                ],
                subtotal: 411.09,
                discountAmount: 17.90,
                taxAmount: 39.32,
                shippingFee: 0,
                totalAmount: 432.51,
                totalCostAmount: 200,
                payments: [
                  { method: 'Credit Card', amount: 432.51, reference: 'AUTH-892104', timestamp: new Date().toISOString() }
                ],
                paymentStatus: 'Paid',
                status: 'Completed',
                cashierName: posShift.cashierName || 'Terminal 01',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                loyaltyPointsEarned: 43,
                loyaltyPointsRedeemed: 0
              };
              setCompletedOrder(targetOrder as Order);
            }}
            className="shrink-0 px-3 py-2 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-h-[40px] whitespace-nowrap"
            title="Design & test thermal receipt templates and QR code printing"
          >
            <Receipt className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="hidden sm:inline">Receipt Studio & QR</span>
            <span className="sm:hidden">Receipts</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCashMovementModal(true)}
            className="shrink-0 px-3 py-2 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-h-[40px] whitespace-nowrap"
            title="Record Cash In or Cash Out movements from the register drawer"
          >
            <Banknote className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Cash In/Out</span>
          </button>

          <button
            type="button"
            onClick={() => setShowReturnModal(true)}
            className="shrink-0 px-3 py-2 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-h-[40px] whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="hidden sm:inline">Process Return</span>
            <span className="sm:hidden">Returns</span>
          </button>

          <button
            type="button"
            onClick={() => setShowShiftModal(true)}
            className="shrink-0 px-3 py-2 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-h-[40px] whitespace-nowrap"
          >
            <Calculator className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span className="hidden sm:inline">Shift & Reconciliation</span>
            <span className="sm:hidden">Reconcile</span>
          </button>
        </div>
      </div>

      {/* 2. MOBILE VIEW TOGGLE TABS (Visible only below md; md+ uses side-by-side POS split) */}
      <div className="grid grid-cols-2 md:hidden bg-slate-200/70 dark:bg-slate-800 p-1 rounded-2xl border border-slate-300/60 dark:border-slate-700 gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setMobileTab('catalog')}
          className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 min-w-0 whitespace-nowrap ${
            mobileTab === 'catalog'
              ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <ShoppingBag className="w-4 h-4 shrink-0" />
          <span className="truncate">Catalog & Scan</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 min-w-0 whitespace-nowrap ${
            mobileTab === 'cart'
              ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Receipt className="w-4 h-4 shrink-0" />
          <span className="truncate ui-number">
            Cart{cartTotalItemCount > 0 ? ` (${cartTotalItemCount} · ${formatCurrency(cartTotal)})` : ''}
          </span>
        </button>
      </div>

      {/* 3. DUAL-PANEL REGISTER WORKSPACE (Side-by-side from md tablet up to desktop) */}
      <div className="flex-1 flex flex-col md:flex-row gap-3 sm:gap-4 min-h-0 md:overflow-hidden">
        
        {/* LEFT PANEL: BARCODE SCANNER & PRODUCT CATALOG */}
        <div
          className={`flex-1 min-w-0 min-h-0 flex-col bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 p-3 sm:p-4 lg:p-5 shadow-xs md:overflow-hidden ${
            mobileTab === 'cart' ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Unified Single Search Bar & Camera Scanner */}
          <div className="relative pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
            {/* Visual Flash Glow Aura Effect on Recognized Scan */}
            {scanFlash && (
              <div className="absolute -inset-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-500 rounded-2xl opacity-90 blur-sm animate-pulse z-0 pointer-events-none" />
            )}
            <form onSubmit={handleBarcodeSubmit} className="relative flex items-center z-10">
              <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors ${scanFlash ? 'text-emerald-500 font-bold' : 'text-sky-500'}`} />
              <input
                id="input-pos-unified-search"
                type="text"
                placeholder="Search catalog or scan barcode / SKU / order #..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full min-h-[44px] border rounded-xl py-2.5 pl-10 pr-28 text-xs sm:text-sm font-semibold placeholder:text-slate-400 focus:outline-none shadow-xs transition-all duration-200 ${
                  scanFlash
                    ? 'bg-emerald-50 dark:bg-emerald-950/80 border-emerald-500 text-emerald-900 dark:text-emerald-100 ring-4 ring-emerald-500/50 shadow-[0_0_25px_rgba(16,185,129,0.45)] scale-[1.01]'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:border-sky-500 focus:bg-white dark:focus:bg-slate-800'
                }`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-22 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Clear search"
                  title="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowScannerModal(true)}
                className={`absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] px-3 text-white rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-xs ${
                  scanFlash
                    ? 'bg-emerald-500 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.6)] scale-105'
                    : 'bg-sky-600 hover:bg-sky-500'
                }`}
                title="Open Camera Barcode & QR Scanner"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Scan</span>
              </button>
            </form>
          </div>

          {/* Barcode Feedback Toast Banner */}
          {scanToast && (
            <div
              className={`my-2 p-2.5 rounded-xl text-xs font-black text-center flex items-center justify-center gap-2 transition-all duration-200 shrink-0 shadow-sm ${
                scanFlash
                  ? 'bg-emerald-500 text-slate-950 border-2 border-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.5)] scale-102 animate-bounce'
                  : 'bg-sky-500/10 border border-sky-500/30 text-sky-600 dark:text-sky-400'
              }`}
            >
              <CheckCircle2 className={`w-4 h-4 shrink-0 ${scanFlash ? 'text-slate-950' : 'text-sky-500'}`} />
              <span>{scanToast}</span>
            </div>
          )}

          {/* Category Chips Bar + Count */}
          <div className="flex items-center justify-between gap-2 py-2.5 shrink-0">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar min-w-0 flex-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <span className="hidden sm:inline-block text-[11px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 ui-number">
              {filteredProducts.length} items
            </span>
          </div>

          {/* Product Cards Grid */}
          <div
            className={`flex-1 min-h-[300px] md:min-h-0 md:overflow-y-auto md:pr-1 pt-1 custom-scrollbar ${
              posCart.length > 0 && mobileTab !== 'cart' ? 'pb-20 md:pb-2' : 'pb-2'
            }`}
          >
            {filteredProducts.length === 0 ? (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 space-y-2.5">
                <Package className="w-10 h-10 text-slate-300 dark:text-slate-600 stroke-1.5" />
                <div>
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    {serverPosProducts !== null && catalogProducts.length === 0
                      ? 'No POS products configured yet'
                      : 'No matching products found'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-sm">
                    {serverPosProducts !== null && catalogProducts.length === 0
                      ? 'Add an active product with opening stock in Product Workspace to sell at this register.'
                      : 'Try clearing your search query or switching back to all categories.'}
                  </p>
                </div>
                {(searchTerm || selectedCategory !== 'All') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setSelectedCategory('All');
                    }}
                    className="min-h-[40px] px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  >
                    Show All Items
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5 sm:gap-3 auto-rows-max pb-2">
                {filteredProducts.map((product) => {
                  const hasMultipleVariants = product.variants.length > 1;
                  const primaryVariant = product.variants[0];
                  if (!primaryVariant) return null;
                  const localStock = getLocationStockForVariant(primaryVariant, currentLocationId);
                  const priceToDisplay =
                    selectedPosCustomer?.tier === 'VIP'
                      ? primaryVariant.memberPrice || primaryVariant.retailPrice
                      : primaryVariant.retailPrice;
                  const imageSrc = product.images?.[0];

                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => handleProductCardClick(product)}
                      className="bg-white dark:bg-slate-800/90 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-2.5 sm:p-3 flex flex-col justify-between cursor-pointer transition-all hover:shadow-md hover:border-sky-500/50 active:scale-[0.98] group text-left shadow-2xs"
                    >
                      <div className="w-full space-y-1.5 sm:space-y-2">
                        <div className="aspect-[4/3] sm:aspect-[16/10] w-full rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-900 relative border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center">
                          {imageSrc ? (
                            <img
                              src={imageSrc}
                              alt={product.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <Package className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                          )}
                        </div>

                        <p className="text-[10px] uppercase font-bold text-sky-600 dark:text-sky-400 tracking-wider truncate">
                          {product.brand || product.category}
                        </p>

                        <h4 className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                          {product.name}
                        </h4>

                        <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[10px]">
                          <span
                            className={`font-bold whitespace-nowrap ui-number ${
                              localStock > 5
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : localStock > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {localStock} in stock
                          </span>
                          <span className="text-slate-400 dark:text-slate-500 font-semibold truncate">
                            {hasMultipleVariants ? `${product.variants.length} opts` : primaryVariant.sku}
                          </span>
                        </div>
                      </div>

                      <div className="w-full mt-2 pt-2 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-black font-mono text-slate-900 dark:text-white ui-number truncate">
                          {formatCurrency(priceToDisplay)}
                        </span>
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 group-hover:bg-sky-600 group-hover:text-white flex items-center justify-center transition-all shrink-0">
                          <Plus className="w-4 h-4" />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Fixed Mobile Checkout CTA Dock anchored cleanly above bottom nav while browsing catalog */}
        {posCart.length > 0 && mobileTab !== 'cart' && (
          <div className="fixed bottom-[68px] inset-x-3 sm:inset-x-6 md:hidden z-30 bg-slate-900 dark:bg-slate-800 text-white rounded-2xl px-3.5 py-2.5 border border-slate-700/90 shadow-xl flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400">Active Cart Total</p>
              <p className="text-xs sm:text-sm font-black text-white ui-number truncate">
                {cartTotalItemCount} {cartTotalItemCount === 1 ? 'item' : 'items'} ·{' '}
                <span className="text-sky-400 font-mono">{formatCurrency(cartTotal)}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMobileTab('cart')}
              className="min-h-[40px] px-3.5 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-black rounded-xl text-xs flex items-center gap-1.5 shadow-md transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Review & Pay</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* RIGHT PANEL: REGISTER CART & CHECKOUT TENDER */}
        <div
          className={`w-full md:w-[312px] xl:w-[388px] 2xl:w-[416px] shrink-0 min-h-0 bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 p-3.5 sm:p-4 lg:p-5 shadow-xs flex-col justify-between md:overflow-hidden ${
            mobileTab === 'catalog' ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="flex-1 flex flex-col min-h-0">
            {/* Cart Header & Customer Selector */}
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center font-bold shrink-0">
                    <Receipt className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight truncate">Active Register Cart</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 ui-number">{cartTotalItemCount} item(s) selected</p>
                  </div>
                </div>

                {posCart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const note = prompt('Enter a note for held cart (optional):') || undefined;
                      holdCurrentPosCart(note);
                    }}
                    className="min-h-[38px] px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Hold</span>
                  </button>
                )}
              </div>

              {/* Customer Attachment Select */}
              <div className="flex items-center gap-1.5">
                <User className="w-4 h-4 text-slate-400 shrink-0" />
                <select
                  id="select-pos-customer"
                  aria-label="Attach Customer"
                  value={selectedPosCustomer?.id || ''}
                  onChange={(e) => {
                    const cust = customers.find((c) => c.id === e.target.value) || null;
                    setSelectedPosCustomer(cust);
                  }}
                  className="flex-1 min-w-0 min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white rounded-xl py-2 px-2.5 focus:outline-none focus:border-sky-500 font-medium truncate"
                >
                  <option value="">Walk-in Retail Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.tier} • {c.loyaltyPoints} pts)
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  id="btn-pos-quick-add-customer"
                  onClick={() => setShowAddCustomerModal(true)}
                  className="min-h-[44px] px-3 py-2 bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 border border-sky-500/30 rounded-xl text-xs font-extrabold flex items-center gap-1 transition-all cursor-pointer shrink-0 whitespace-nowrap"
                  title="Quick Add New Customer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>+ New</span>
                </button>

                {selectedPosCustomer && (
                  <button
                    type="button"
                    onClick={() => setSelectedPosCustomer(null)}
                    className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    aria-label="Remove attached customer"
                    title="Remove attached customer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {selectedPosCustomer && (
                <div className="p-2.5 bg-sky-500/10 border border-sky-500/20 rounded-xl text-[11px] text-sky-700 dark:text-sky-300 flex flex-wrap justify-between gap-2 font-bold ui-number">
                  <span>Tier: <strong>{selectedPosCustomer.tier}</strong></span>
                  <span>Points: <strong>{selectedPosCustomer.loyaltyPoints}</strong></span>
                  <span>Credit: <strong>{formatCurrency(selectedPosCustomer.storeCreditBalance)}</strong></span>
                </div>
              )}
            </div>

            {/* Cart Items Scrollable List */}
            <div className="flex-1 min-h-[200px] md:min-h-0 md:overflow-y-auto space-y-2.5 py-2.5 md:pr-1 custom-scrollbar">
              {posCart.length === 0 ? (
                <div className="h-full min-h-[200px] flex flex-col items-center justify-center py-8 text-center text-slate-400 text-xs space-y-2">
                  <Receipt className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-700 stroke-1" />
                  <p className="font-bold text-slate-600 dark:text-slate-300">Register cart is empty</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[220px]">
                    Scan product barcodes or tap items from the catalog on the left
                  </p>
                  <button
                    type="button"
                    onClick={() => setMobileTab('catalog')}
                    className="md:hidden mt-3 min-h-[44px] px-4 py-2 bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/30 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>Browse Catalog</span>
                  </button>
                </div>
              ) : (
                posCart.map((item) => {
                  const lineTotal = item.price * item.quantity * (1 - (item.discountPercentage || 0) / 100);
                  const rawLineTotal = item.price * item.quantity;
                  return (
                    <div
                      key={item.variantId}
                      className="p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/70 border border-slate-200/90 dark:border-slate-700/80 space-y-2.5 text-xs"
                    >
                      {/* Row 1: Full Item Name, Variant/Unit Price, and Line Total */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                            {item.productName}
                          </p>
                          <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mt-0.5 ui-number">
                            {item.variantName} • <span className="font-mono font-semibold">{formatCurrency(item.price)}</span> / {item.unit || 'ea'}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-sm font-black font-mono text-slate-900 dark:text-white ui-number">
                            {formatCurrency(lineTotal)}
                          </p>
                          {Boolean(item.discountPercentage) && (
                            <p className="text-[10px] font-mono text-slate-400 line-through ui-number">
                              {formatCurrency(rawLineTotal)}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Row 2: Price/Discount Override + Quantity Stepper & Delete */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => setSelectedOverrideItem(item)}
                            className="min-h-[36px] text-[11px] bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/30 px-2.5 py-1 rounded-lg flex items-center gap-1 font-bold cursor-pointer transition-colors"
                            title="Edit Unit Price or Line Discount"
                          >
                            <Tag className="w-3 h-3 shrink-0" />
                            <span>
                              {item.discountPercentage
                                ? `Disc: ${item.discountPercentage}%`
                                : item.price !== (item.originalPrice || item.price)
                                ? `Custom: ${formatCurrency(item.price)}`
                                : 'Price / Disc'}
                            </span>
                          </button>

                          {item.overrideApproved && (
                            <span
                              className="text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded-md font-extrabold flex items-center gap-1"
                              title={`Approved by ${item.overrideApprovedBy}. Reason: ${item.overrideReason || 'Manager Approval'}`}
                            >
                              <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                              <span>Mgr Approved</span>
                            </span>
                          )}

                          {!item.overrideApproved &&
                            item.minSellingPrice &&
                            item.price * (1 - (item.discountPercentage || 0) / 100) < item.minSellingPrice && (
                              <span className="text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded-md font-bold flex items-center gap-1">
                                <Lock className="w-3 h-3 text-amber-600" />
                                <span>Below MSP</span>
                              </span>
                            )}
                        </div>

                        <div className="flex items-center gap-1.5 ml-auto shrink-0">
                          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 rounded-xl p-0.5 border border-slate-200 dark:border-slate-700">
                            <button
                              type="button"
                              onClick={() => updatePosCartItemQty(item.variantId, item.quantity - 1)}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              aria-label={`Decrease quantity for ${item.productName}`}
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-6 text-center font-black text-slate-900 dark:text-white text-xs ui-number">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updatePosCartItemQty(item.variantId, item.quantity + 1)}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              aria-label={`Increase quantity for ${item.productName}`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeFromPosCart(item.variantId)}
                            className="w-9 h-9 flex items-center justify-center rounded-xl text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-transparent hover:border-rose-500/20 transition-colors cursor-pointer"
                            aria-label={`Remove ${item.productName}`}
                            title="Remove Item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Cart Footer Totals & Checkout Button */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3 shrink-0">
            {!isShiftOpen && (
              <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-center justify-between gap-2 text-xs">
                <span className="text-amber-800 dark:text-amber-300 font-semibold flex items-center gap-1.5 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="truncate">Shift closed. Open shift to sell.</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowShiftModal(true)}
                  className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-lg text-[11px] shrink-0 cursor-pointer"
                >
                  Open Shift
                </button>
              </div>
            )}

            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>Subtotal:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200 ui-number">{formatCurrency(cartSubtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>Tax (VAT/Sales):</span>
                <span className="font-bold text-slate-800 dark:text-slate-200 ui-number">{formatCurrency(cartTax)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900 dark:text-white pt-2 border-t border-slate-100 dark:border-slate-800">
                <span>Total Due:</span>
                <span className="text-sky-600 dark:text-sky-400 font-mono text-xl font-black ui-number">
                  {formatCurrency(cartTotal)}
                </span>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                id="btn-pos-clear"
                disabled={posCart.length === 0}
                onClick={clearPosCart}
                className="min-h-[44px] py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 rounded-xl text-xs font-bold border border-slate-200/80 dark:border-slate-700 transition-all cursor-pointer"
              >
                Clear Cart
              </button>
              <button
                type="button"
                id="btn-pos-hold-alt"
                disabled={posCart.length === 0}
                onClick={() => {
                  const note = prompt('Enter note for held cart:') || undefined;
                  holdCurrentPosCart(note);
                }}
                className="min-h-[44px] py-2.5 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-40 text-amber-700 dark:text-amber-400 border border-amber-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Hold Sale
              </button>
            </div>

            <button
              type="button"
              id="btn-pos-checkout"
              disabled={posCart.length === 0 || (!isShiftOpen && !isMockOffline && networkState !== 'offline')}
              onClick={openCheckout}
              className="w-full min-h-[48px] py-3.5 bg-gradient-to-r from-sky-600 to-indigo-600 hover:opacity-95 disabled:opacity-40 text-white rounded-2xl text-sm font-extrabold shadow-md shadow-sky-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer ui-number"
            >
              <Banknote className="w-5 h-5 shrink-0" />
              <span>PAY / TENDER {formatCurrency(cartTotal)}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4. POS KEYBOARD SHORTCUTS QUICK REFERENCE FOOTER (Desktop Hardware Keyboard Viewports) */}
      <div
        role="region"
        aria-label="POS Keyboard Shortcuts Reference"
        className="hidden lg:flex py-1.5 px-3 bg-slate-100/90 dark:bg-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-700/80 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap items-center justify-between gap-1.5 shrink-0"
      >
        <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
          <span>Shortcuts:</span>
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 shadow-2xs">F2</kbd>
            <span>Search</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 shadow-2xs">F3</kbd>
            <span>Customer</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 shadow-2xs">F4</kbd>
            <span>Cart/Catalog</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 shadow-2xs">F7</kbd>
            <span>Returns</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 shadow-2xs">F8</kbd>
            <span>Hold Cart</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-sky-100 dark:bg-sky-950 border border-sky-300 dark:border-sky-700 rounded text-[10px] font-mono font-black text-sky-700 dark:text-sky-300 shadow-2xs">F9</kbd>
            <span className="font-bold text-sky-700 dark:text-sky-300">Tender</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 shadow-2xs">F10</kbd>
            <span>Shift</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 shadow-2xs">Esc</kbd>
            <span>Clear/Blur</span>
          </span>
        </div>
      </div>

      {/* MODAL 1: VARIANT SELECTOR */}
      {selectedProductForVariant && (
        <Modal
          isOpen={!!selectedProductForVariant}
          onClose={() => setSelectedProductForVariant(null)}
          title={`Select Variant: ${selectedProductForVariant.name}`}
          size="md"
        >
          <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar">
            {selectedProductForVariant.variants.map((v) => {
              const stock = getLocationStockForVariant(v, currentLocationId);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    addToPosCart(selectedProductForVariant, v);
                    triggerScanToast(`Added: ${selectedProductForVariant.name} (${v.name})`);
                    setSelectedProductForVariant(null);
                  }}
                  className="w-full min-h-[56px] p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-slate-900 dark:text-white truncate">{v.name}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">SKU: {v.sku}</p>
                    <span className="text-[10px] text-sky-600 dark:text-sky-400 font-bold ui-number">{stock} in store stock</span>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-sm font-black font-mono text-slate-900 dark:text-white ui-number">
                      {formatCurrency(v.retailPrice)}
                    </span>
                    <div className="mt-1 px-2.5 py-1 bg-sky-600 text-white rounded-lg text-[10px] font-bold">
                      Add +
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </Modal>
      )}

      {/* MODAL 2: CHECKOUT / MULTI-TENDER & QUICK CASH DENOMINATIONS */}
      <Modal
        isOpen={showCheckoutModal}
        onClose={() => setShowCheckoutModal(false)}
        title={`POS Payment Tender — ${formatCurrency(cartTotal)}`}
        size="lg"
        footer={
          <div className="flex flex-col-reverse sm:flex-row gap-2 w-full">
            <button
              type="button"
              onClick={() => setShowCheckoutModal(false)}
              className="w-full sm:flex-1 min-h-[44px] py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-2xl font-bold transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              id="btn-confirm-pos-payment"
              onClick={handleExecuteCheckout}
              className="w-full sm:flex-2 min-h-[48px] py-3 bg-gradient-to-r from-sky-600 to-indigo-600 hover:opacity-95 text-white rounded-2xl font-black shadow-md shadow-sky-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>Complete & Print Receipt</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {checkoutError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{checkoutError}</span>
            </div>
          )}
          {/* Mode Switcher: Single vs Split */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700">
            <span className="font-bold text-slate-700 dark:text-slate-300 px-1">Tender Strategy:</span>
            <div className="grid grid-cols-2 sm:flex gap-1.5">
              <button
                type="button"
                onClick={() => setIsSplitPayment(false)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  !isSplitPayment ? 'bg-sky-600 text-white shadow-xs' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Single Method
              </button>
              <button
                type="button"
                onClick={() => setIsSplitPayment(true)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isSplitPayment ? 'bg-sky-600 text-white shadow-xs' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Split Payment
              </button>
            </div>
          </div>

          {!isSplitPayment ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['Cash', 'Credit Card', 'Mobile Money', 'Fintech Wallet'] as PaymentMethod[]).map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPrimaryPaymentMethod(method)}
                    className={`min-h-[72px] p-3 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      primaryPaymentMethod === method
                        ? 'bg-sky-500/10 border-sky-500 text-sky-600 dark:text-sky-400 shadow-xs'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {method === 'Cash' && <Banknote className="w-5 h-5 text-emerald-500" />}
                    {method === 'Credit Card' && <CreditCard className="w-5 h-5 text-sky-500" />}
                    {method === 'Mobile Money' && <Smartphone className="w-5 h-5 text-amber-500" />}
                    {method === 'Fintech Wallet' && <Wallet className="w-5 h-5 text-indigo-500" />}
                    <span className="text-[11px] font-bold">{method}</span>
                  </button>
                ))}
              </div>

              {/* Cash Tender Input & Denominations */}
              {primaryPaymentMethod === 'Cash' && (
                <div className="space-y-3 bg-slate-50 dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <label className="text-slate-700 dark:text-slate-300 font-bold">Cash Tendered:</label>
                    <input
                      type="number"
                      step="0.01"
                      value={tenderCashAmount}
                      onChange={(e) => setTenderCashAmount(e.target.value)}
                      className="w-36 min-h-[44px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-right font-black text-slate-900 dark:text-white text-base ui-number"
                    />
                  </div>

                  {/* Quick Cash Presets */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={setExactTenderCash}
                      className="min-h-[40px] px-3 py-1.5 bg-sky-600 text-white rounded-xl text-xs font-bold cursor-pointer ui-number"
                    >
                      Exact ({formatDisplayAmount(dueDisplayTotal)})
                    </button>
                    {[10, 20, 50, 100].map((baseAmt) => {
                      const presetAmt = Math.round(convertCurrency(baseAmt));
                      return (
                        <button
                          key={baseAmt}
                          type="button"
                          onClick={() => setTenderPreset(presetAmt)}
                          className="min-h-[40px] px-3 py-1.5 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-600 rounded-xl text-xs font-bold cursor-pointer ui-number"
                        >
                          {formatDisplayAmount(presetAmt)}
                        </button>
                      );
                    })}
                  </div>

                  {parsedTenderDisplay >= dueDisplayTotal && (
                    <div className="flex justify-between items-center text-emerald-600 dark:text-emerald-400 font-black text-sm pt-2 border-t border-slate-200 dark:border-slate-700">
                      <span>Change Due to Customer:</span>
                      <span className="text-lg font-mono ui-number">{formatDisplayAmount(Math.max(0, parsedTenderDisplay - dueDisplayTotal))}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 bg-slate-50 dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
              <p className="font-bold text-slate-700 dark:text-slate-300 text-[11px] uppercase tracking-wider">
                Split Method Breakdown
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400 font-medium">Cash Tender:</span>
                <input
                  type="number"
                  step="0.01"
                  value={splitCash}
                  onChange={(e) => setSplitCash(e.target.value)}
                  className="w-32 min-h-[42px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-right font-bold text-slate-900 dark:text-white ui-number"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400 font-medium">Card Tender:</span>
                <input
                  type="number"
                  step="0.01"
                  value={splitCard}
                  onChange={(e) => setSplitCard(e.target.value)}
                  className="w-32 min-h-[42px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-right font-bold text-slate-900 dark:text-white ui-number"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400 font-medium">Mobile Money:</span>
                <input
                  type="number"
                  step="0.01"
                  value={splitMobile}
                  onChange={(e) => setSplitMobile(e.target.value)}
                  className="w-32 min-h-[42px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-right font-bold text-slate-900 dark:text-white ui-number"
                />
              </div>
            </div>
          )}

          {/* Optional Coupon Code */}
          <div className="pt-2">
            <input
              type="text"
              placeholder="Optional Promo / Voucher Code (e.g. WELCOME20)"
              value={appliedPromoCode}
              onChange={(e) => setAppliedPromoCode(e.target.value.toUpperCase())}
              className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 px-3 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 uppercase font-mono"
            />
          </div>
        </div>
      </Modal>

      {/* MODAL 3: HELD / SUSPENDED CARTS QUEUE */}
      <Modal
        isOpen={showHeldModal}
        onClose={() => setShowHeldModal(false)}
        title={`Suspended / Held Sales Queue (${heldCarts.length})`}
        size="md"
      >
        <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar">
          {heldCarts.length === 0 ? (
            <p className="text-center text-slate-400 py-6 text-xs">No suspended sales in queue</p>
          ) : (
            heldCarts.map((h) => (
              <div
                key={h.id}
                className="p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white truncate">{h.cartId} • {h.customerName}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 ui-number">
                    {h.items.length} items • Held at {new Date(h.heldAt).toLocaleTimeString()}
                  </p>
                  {h.note && <p className="text-[10px] text-amber-600 dark:text-amber-400 italic">"{h.note}"</p>}
                </div>
                <div className="flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      resumeHeldPosCart(h.id);
                      setShowHeldModal(false);
                    }}
                    className="min-h-[40px] px-3.5 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => removeHeldPosCart(h.id)}
                    className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    aria-label="Delete held cart"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* MODAL 4: POS RETURN / REFUND WORKSPACE & RECEIPT SCANNER */}
      <ReturnRefundModal
        isOpen={showReturnModal}
        onClose={() => {
          setShowReturnModal(false);
          setReturnError(null);
        }}
        orderNumberInput={returnOrderNumber}
        onOrderNumberInputChange={setReturnOrderNumber}
        onLookupOrder={handleSearchReturnOrder}
        lookupLoading={returnLookupLoading}
        loadedOrder={foundReturnOrder}
        onClearLoadedOrder={() => {
          setFoundReturnOrder(null);
          setReturnItemsState({});
          setReturnError(null);
        }}
        returnItemsState={returnItemsState}
        onChangeReturnItemQty={(variantId, qty) => {
          setReturnItemsState((prev) => ({
            ...prev,
            [variantId]: { qty },
          }));
        }}
        onReturnAllRemaining={() => {
          if (!foundReturnOrder) return;
          const all: { [variantId: string]: { qty: number } } = {};
          foundReturnOrder.items.forEach((it) => {
            all[it.variantId] = { qty: it.remainingQty };
          });
          setReturnItemsState(all);
        }}
        onClearReturnSelection={() => {
          if (!foundReturnOrder) return;
          const cleared: { [variantId: string]: { qty: number } } = {};
          foundReturnOrder.items.forEach((it) => {
            cleared[it.variantId] = { qty: 0 };
          });
          setReturnItemsState(cleared);
        }}
        refundMethod={returnRefundMethod}
        onChangeRefundMethod={setReturnRefundMethod}
        returnError={returnError}
        onClearReturnError={() => setReturnError(null)}
        onConfirmReturn={handleConfirmReturn}
        returnSubmitting={returnSubmitting}
        completedReturn={completedReturn}
        onResetForAnotherReturn={() => {
          setCompletedReturn(null);
          setFoundReturnOrder(null);
          setReturnOrderNumber('');
          setReturnItemsState({});
          setReturnError(null);
        }}
        isShiftOpen={isShiftOpen}
        formatCurrency={formatCurrency}
        serverAuthorityNotice={RETURN_SERVER_AUTHORITY_NOTICE}
      />

      {/* MODAL 5: QUICK ADD CUSTOMER */}
      <Modal
        isOpen={showAddCustomerModal}
        onClose={() => setShowAddCustomerModal(false)}
        title="Quick Add Customer"
        size="md"
      >
        <form onSubmit={handleCreateQuickCustomer} className="space-y-3.5 text-xs">
          <div>
            <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">
              Full Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Sarah Jenkins"
              value={newCustomerForm.name}
              onChange={(e) => setNewCustomerForm({ ...newCustomerForm, name: e.target.value })}
              className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl py-2 px-3 focus:outline-none focus:border-sky-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">
                Phone Number
              </label>
              <input
                type="tel"
                placeholder="e.g. +1 (555) 234-5678"
                value={newCustomerForm.phone}
                onChange={(e) => setNewCustomerForm({ ...newCustomerForm, phone: e.target.value })}
                className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl py-2 px-3 focus:outline-none focus:border-sky-500 font-medium"
              />
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">
                Email Address
              </label>
              <input
                type="email"
                placeholder="e.g. sarah@example.com"
                value={newCustomerForm.email}
                onChange={(e) => setNewCustomerForm({ ...newCustomerForm, email: e.target.value })}
                className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl py-2 px-3 focus:outline-none focus:border-sky-500 font-medium"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">
                Membership Tier
              </label>
              <select
                value={newCustomerForm.tier}
                onChange={(e) => setNewCustomerForm({ ...newCustomerForm, tier: e.target.value as any })}
                className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl py-2 px-3 focus:outline-none focus:border-sky-500 font-medium"
              >
                <option value="Bronze">Bronze Tier</option>
                <option value="Silver">Silver Tier</option>
                <option value="Gold">Gold Tier</option>
                <option value="VIP">VIP Tier</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">
                Customer Group
              </label>
              <select
                value={newCustomerForm.customerGroup}
                onChange={(e) => setNewCustomerForm({ ...newCustomerForm, customerGroup: e.target.value as any })}
                className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl py-2 px-3 focus:outline-none focus:border-sky-500 font-medium"
              >
                <option value="Retail">Retail</option>
                <option value="Wholesale">Wholesale</option>
                <option value="Corporate">Corporate</option>
                <option value="VIP Member">VIP Member</option>
              </select>
            </div>
          </div>

          <div className="pt-3 flex flex-col-reverse sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => setShowAddCustomerModal(false)}
              className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl font-bold transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              id="btn-submit-quick-customer"
              className="w-full sm:flex-2 min-h-[44px] py-2.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl font-black shadow-md shadow-sky-600/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Create & Attach</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Price Override & Manager Approval Modal */}
      <PriceOverrideModal
        item={selectedOverrideItem}
        isOpen={!!selectedOverrideItem}
        onClose={() => setSelectedOverrideItem(null)}
        onApplyOverride={(variantId, newPrice, disc, overrideInfo) => {
          updatePosCartItemPriceAndDiscount(variantId, newPrice, disc, overrideInfo);
        }}
      />

      {/* Receipts, Cash Movement & Shift Operations Modals */}
      <ReceiptModal order={completedOrder} onClose={() => setCompletedOrder(null)} />
      <ShiftModal isOpen={showShiftModal} onClose={() => setShowShiftModal(false)} />
      <CashMovementModal isOpen={showCashMovementModal} onClose={() => setShowCashMovementModal(false)} />
      <BarcodeQrScannerModal
        isOpen={showScannerModal}
        onClose={() => setShowScannerModal(false)}
        onScanResult={handleBarcodeOrQrScan}
      />
    </div>
  );
};
