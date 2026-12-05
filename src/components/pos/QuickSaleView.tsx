import React, { useState, useRef, useEffect } from 'react';
import { useCommerce } from '../../context/CommerceContext';
import { authClient } from '../../services/authClient';
import { Product, ProductVariant, PaymentRecord, Order } from '../../types';
import { BarcodeQrScannerModal } from './BarcodeQrScannerModal';
import { Modal } from '../ui/Modal';
import {
  Search,
  Camera,
  Plus,
  Minus,
  Trash2,
  Banknote,
  CreditCard,
  Smartphone,
  CheckCircle2,
  User,
  ShoppingBag,
  RotateCcw,
  Receipt,
  X,
  ArrowRight,
  Calculator,
  Tablet,
  LayoutGrid,
  AlertTriangle,
  Package,
} from 'lucide-react';

interface QuickSaleViewProps {
  onSwitchToStandard: () => void;
  onOpenReceipt: (order: Order) => void;
  onOpenShift: () => void;
  onOpenCashMovement: () => void;
}

export const QuickSaleView: React.FC<QuickSaleViewProps> = ({
  onSwitchToStandard,
  onOpenReceipt,
  onOpenShift,
  onOpenCashMovement,
}) => {
  const {
    products,
    serverPosProducts,
    posCart,
    addToPosCart,
    updatePosCartItemQty,
    removeFromPosCart,
    clearPosCart,
    selectedPosCustomer,
    setSelectedPosCustomer,
    customers,
    orders,
    processPosCheckout,
    posShift,
    refreshPosState,
    currentLocation,
    currentLocationId,
    getLocationStockForVariant,
    convertCurrency,
    currentCurrency,
    formatCurrency,
    formatDisplayAmount,
  } = useCommerce();

  const catalogProducts = serverPosProducts !== null ? serverPosProducts : products;

  // Mobile (< md) 3-pane switcher: 'catalog' | 'keypad' | 'cart'
  const [mobileTab, setMobileTab] = useState<'catalog' | 'keypad' | 'cart'>('catalog');
  // Tablet (md - lg) left-column mode switcher: 'catalog' | 'keypad'
  const [tabletLeftMode, setTabletLeftMode] = useState<'catalog' | 'keypad'>('catalog');

  // Unified Search & Barcode state
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [scanToast, setScanToast] = useState<{ msg: string; isSuccess: boolean } | null>(null);
  const [scanFlash, setScanFlash] = useState<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Variant Picker Modal for multi-variant catalog items
  const [variantPickerProduct, setVariantPickerProduct] = useState<Product | null>(null);

  // Dual-Mode Touch Keypad State ('tender' = Cash Received & Change Calculator, 'sku' = SKU / Barcode Entry)
  const [keypadMode, setKeypadMode] = useState<'tender' | 'sku'>('tender');
  const [keypadValue, setKeypadValue] = useState('');
  const [isLookingUpSku, setIsLookingUpSku] = useState(false);

  // Express Checkout & Change Display State
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [lastChangeDue, setLastChangeDue] = useState<number | null>(null);
  const [lastTendered, setLastTendered] = useState<number | null>(null);
  const [isProcessingExpress, setIsProcessingExpress] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Customer Selector Popover state
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [customerQuery, setCustomerQuery] = useState('');

  useEffect(() => {
    void refreshPosState();
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Only active catalog products with at least one variant
  const activeProducts = catalogProducts.filter((p) => p.status === 'active' && p.variants.length > 0);
  const categories = ['All', 'Favorites', ...Array.from(new Set(activeProducts.map((p) => p.category)))];

  // Cart Totals — match per-item discount & taxRate semantics used by server checkout
  const subtotal = posCart.reduce(
    (acc, item) => acc + item.price * item.quantity * (1 - (item.discountPercentage || 0) / 100),
    0
  );
  const tax = posCart.reduce((acc, item) => {
    const lineSub = item.price * item.quantity * (1 - (item.discountPercentage || 0) / 100);
    return acc + lineSub * ((item.taxRate ?? 10) / 100);
  }, 0);
  const total = subtotal + tax;
  const totalItemCount = posCart.reduce((acc, item) => acc + item.quantity, 0);

  // Filtered Products
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredProducts = activeProducts.filter((product) => {
    const matchesSearch =
      !normalizedSearch ||
      product.name.toLowerCase().includes(normalizedSearch) ||
      product.category.toLowerCase().includes(normalizedSearch) ||
      product.variants.some(
        (v) =>
          v.sku.toLowerCase().includes(normalizedSearch) ||
          (v.barcode && v.barcode.toLowerCase().includes(normalizedSearch))
      );

    if (selectedCategory === 'All') return matchesSearch;
    if (selectedCategory === 'Favorites') return matchesSearch && Boolean(product.rating && product.rating >= 4.5);
    return matchesSearch && product.category === selectedCategory;
  });

  // Filtered customers for attachment popover
  const normalizedCustQuery = customerQuery.trim().toLowerCase();
  const filteredCustomers = customers.filter(
    (c) =>
      !normalizedCustQuery ||
      c.name.toLowerCase().includes(normalizedCustQuery) ||
      c.email.toLowerCase().includes(normalizedCustQuery) ||
      (c.phone && c.phone.toLowerCase().includes(normalizedCustQuery))
  );

  const getEffectivePrice = (variant: ProductVariant) => {
    if (selectedPosCustomer?.tier === 'VIP') return variant.memberPrice || variant.retailPrice;
    if (selectedPosCustomer?.customerGroup === 'Wholesale') return variant.wholesalePrice || variant.retailPrice;
    return variant.retailPrice;
  };

  const triggerScanToast = (msg: string, isSuccess = true) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);

    setScanToast({ msg, isSuccess });
    if (isSuccess) {
      setScanFlash(true);
      flashTimerRef.current = setTimeout(() => setScanFlash(false), 700);
    } else {
      setScanFlash(false);
    }
    toastTimerRef.current = setTimeout(() => {
      setScanToast(null);
    }, 3200);
  };

  // Handle Barcode & QR Code scan (from input submit or scanner modal)
  const handleBarcodeOrQrScan = (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;

    // 1. Check active Product / Variant match
    let matchedProduct: Product | undefined;
    let matchedVariant: ProductVariant | undefined;

    for (const prod of activeProducts) {
      for (const v of prod.variants) {
        if (
          v.sku.toUpperCase() === trimmed.toUpperCase() ||
          (v.barcode && v.barcode.toUpperCase() === trimmed.toUpperCase()) ||
          prod.id === trimmed
        ) {
          matchedProduct = prod;
          matchedVariant = v;
          break;
        }
      }
      if (matchedProduct) break;
    }

    if (matchedProduct && matchedVariant) {
      addToPosCart(matchedProduct, matchedVariant);
      setCheckoutError(null);
      triggerScanToast(`Added item: ${matchedProduct.name} (${matchedVariant.name})`);
      setSearchTerm('');
      return;
    }

    // 2. Check Customer match
    const matchedCustomer = customers.find(
      (c) => c.id.toUpperCase() === trimmed.toUpperCase() || c.email.toLowerCase() === trimmed.toLowerCase()
    );
    if (matchedCustomer) {
      setSelectedPosCustomer(matchedCustomer);
      triggerScanToast(`Attached customer: ${matchedCustomer.name}`);
      setSearchTerm('');
      return;
    }

    // 3. Check Order match
    const matchedOrder = orders.find(
      (o) => o.id.toUpperCase() === trimmed.toUpperCase() || o.orderNumber.toUpperCase() === trimmed.toUpperCase()
    );
    if (matchedOrder) {
      onOpenReceipt(matchedOrder);
      triggerScanToast(`Opened Order #${matchedOrder.orderNumber}`);
      setSearchTerm('');
      return;
    }

    triggerScanToast(`No match found for barcode/QR: "${trimmed}"`, false);
  };

  // Submit on the single unified search bar
  const handleUnifiedSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;
    handleBarcodeOrQrScan(searchTerm);
  };

  // Handle tapping a product tile
  const handleProductTileClick = (product: Product) => {
    if (product.variants.length > 1) {
      setVariantPickerProduct(product);
      return;
    }
    const defaultVariant = product.variants[0];
    if (!defaultVariant) return;
    addToPosCart(product, defaultVariant);
    setCheckoutError(null);
  };

  // Touch Numpad key handler (Cash Tender amount OR SKU/Barcode digits)
  const handleNumpadKey = (key: string) => {
    if (key === 'C') {
      setKeypadValue('');
      return;
    }
    if (key === 'DEL') {
      setKeypadValue((prev) => prev.slice(0, -1));
      return;
    }

    if (keypadMode === 'sku') {
      setKeypadValue((prev) => {
        if (prev.length >= 24) return prev;
        return prev + key;
      });
      return;
    }

    if (key === '.') {
      setKeypadValue((prev) => {
        if (prev.includes('.')) return prev;
        return prev === '' ? '0.' : `${prev}.`;
      });
      return;
    }

    setKeypadValue((prev) => {
      const dotIdx = prev.indexOf('.');
      if (dotIdx !== -1 && prev.length - dotIdx > 2) return prev;
      if (prev === '0' && key !== '.') return key;
      if (prev.length >= 9) return prev;
      return prev + key;
    });
  };

  // Manual SKU / Barcode Lookup via Keypad
  const handleSkuKeypadLookup = async () => {
    const query = keypadValue.trim();
    if (!query || isLookingUpSku) return;

    // 1. Check currently loaded catalog products first
    for (const prod of activeProducts) {
      for (const v of prod.variants) {
        if (
          v.sku.toUpperCase() === query.toUpperCase() ||
          (v.barcode && v.barcode.toUpperCase() === query.toUpperCase()) ||
          prod.id === query
        ) {
          addToPosCart(prod, v);
          setCheckoutError(null);
          triggerScanToast(`Added item: ${prod.name} (${v.name})`);
          setKeypadValue('');
          return;
        }
      }
    }

    // 2. Query server POS search endpoint for freshly added DB items
    setIsLookingUpSku(true);
    try {
      const res = await fetch(`/api/pos/products/search?q=${encodeURIComponent(query)}`, {
        headers: { Accept: 'application/json', ...authClient.getAuthHeaders() },
        credentials: 'include',
      });
      const body = await res.json().catch(() => null);
      const match = res.ok && Array.isArray(body?.products) ? body.products[0] : null;
      if (match) {
        const mappedProduct: Product = {
          id: match.product_id,
          name: match.product_name,
          slug: match.product_id,
          brand: 'Store Catalog',
          category: 'General',
          subcategory: 'General',
          description: '',
          shortDescription: match.product_name,
          unit: 'pcs',
          taxRate: Number(match.tax_rate || 0),
          rating: 5,
          reviewCount: 0,
          tags: [],
          variants: [
            {
              id: match.variant_id,
              name: match.variant_name || 'Default',
              sku: match.sku,
              barcode: match.barcode || '',
              costPrice: Number(match.cost_price || 0),
              retailPrice: Number(match.retail_price || 0),
              wholesalePrice: Number(match.retail_price || 0),
              memberPrice: Number(match.retail_price || 0),
              minSellingPrice: Number(match.retail_price || 0),
              stockByLocation: {},
              lowStockThreshold: 5,
              attributes: {},
            },
          ],
          images: [],
          status: 'active',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        addToPosCart(mappedProduct, mappedProduct.variants[0]);
        setCheckoutError(null);
        triggerScanToast(`Added item: ${mappedProduct.name} (${match.sku})`);
        setKeypadValue('');
        void refreshPosState();
        return;
      }
      triggerScanToast(`No catalog item matched "${query}"`, false);
    } catch {
      triggerScanToast(`Unable to look up "${query}"`, false);
    } finally {
      setIsLookingUpSku(false);
    }
  };

  // Express One-Tap Checkout Execution (properly awaits authoritative checkout Promise)
  const handleExpressCheckout = async (
    method: 'Cash' | 'Credit Card' | 'Mobile Money',
    cashTenderedAmount?: number
  ) => {
    if (posCart.length === 0 || isProcessingExpress) return;

    setIsProcessingExpress(true);
    setCheckoutError(null);

    const roundedTotal = Math.round(total * 100) / 100;
    const tender = cashTenderedAmount !== undefined ? Math.max(roundedTotal, cashTenderedAmount) : roundedTotal;
    const change = method === 'Cash' && tender > roundedTotal ? tender - roundedTotal : 0;

    const paymentRecords: PaymentRecord[] = [
      {
        method,
        amount: tender,
        reference:
          method === 'Cash'
            ? `CASH-EXPRESS-${Date.now().toString().slice(-4)}`
            : `TAP-AUTH-${Date.now().toString().slice(-6)}`,
        timestamp: new Date().toISOString(),
      },
    ];

    try {
      const order = await processPosCheckout(paymentRecords);
      const authoritativeTotal = typeof order.totalAmount === 'number' ? order.totalAmount : roundedTotal;
      const authoritativeChange =
        method === 'Cash' && tender > authoritativeTotal ? tender - authoritativeTotal : change;

      setCompletedOrder(order);
      setLastTendered(tender);
      setLastChangeDue(authoritativeChange);
      if (keypadMode === 'tender') {
        setKeypadValue('');
      }
    } catch (error: any) {
      const msg = error?.message || 'Unable to complete Express Checkout. Please verify register shift and stock.';
      setCheckoutError(msg);
    } finally {
      setIsProcessingExpress(false);
    }
  };

  const handleDismissCompletedOrder = () => {
    setCompletedOrder(null);
    setLastChangeDue(null);
    setLastTendered(null);
  };

  const handlePrintCompletedReceipt = () => {
    if (!completedOrder) return;
    const orderToPrint = completedOrder;
    handleDismissCompletedOrder();
    onOpenReceipt(orderToPrint);
  };

  const currencyRate = currentCurrency?.rate && currentCurrency.rate > 0 ? currentCurrency.rate : 1;
  const parsedTenderDisplay = parseFloat(keypadValue);
  const hasValidTenderInput = keypadMode === 'tender' && Number.isFinite(parsedTenderDisplay) && parsedTenderDisplay > 0;
  const dueDisplayTotal = Math.round(convertCurrency(total) * 100) / 100;
  const tenderChangeDueDisplay = hasValidTenderInput ? Math.max(0, parsedTenderDisplay - dueDisplayTotal) : 0;
  const tenderShortfallDisplay = hasValidTenderInput ? Math.max(0, dueDisplayTotal - parsedTenderDisplay) : dueDisplayTotal;
  const isTenderEnough = posCart.length > 0 && hasValidTenderInput && parsedTenderDisplay + 0.001 >= dueDisplayTotal;
  const parsedTenderBaseUsd = hasValidTenderInput ? Math.round((parsedTenderDisplay / currencyRate) * 100) / 100 : 0;
  const isShiftOpen = posShift.status === 'Open' && Boolean(posShift.id) && posShift.id !== 'shift-downtown-042';

  return (
    <div className="flex flex-col min-h-[calc(100dvh-10.5rem)] md:h-full bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 md:overflow-hidden font-sans rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg">
      {/* 1. TOP QUICK SALE ACTION HEADER */}
      <div className="bg-slate-900 text-white px-3.5 sm:px-4 py-2.5 sm:py-3 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 gap-2.5 rounded-t-2xl">
        <div className="flex items-center space-x-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center font-black shrink-0">
            <Tablet className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h2 className="text-xs sm:text-base font-black tracking-tight text-white truncate">
                Tablet Quick Sale
              </h2>
              <span aria-hidden="true" className="hidden sm:inline text-slate-600">·</span>
              <span className="hidden sm:inline text-[11px] font-bold text-amber-400">
                Express Register
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-medium truncate">
              {currentLocation.name} · {posShift.cashierName || 'Unassigned'} ·{' '}
              <span className={isShiftOpen ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                {isShiftOpen ? 'Open' : 'Closed'} Shift
              </span>
            </p>
          </div>
        </div>

        {/* Header Action Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar sm:flex-wrap shrink-0">
          <button
            type="button"
            onClick={onOpenCashMovement}
            className="shrink-0 min-h-[40px] px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-700 whitespace-nowrap"
          >
            <Banknote className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Cash In/Out</span>
          </button>

          <button
            type="button"
            onClick={onOpenShift}
            className="shrink-0 min-h-[40px] px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-700 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Shift</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToStandard}
            className="shrink-0 min-h-[40px] px-3 sm:px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition-all cursor-pointer whitespace-nowrap ml-auto sm:ml-0"
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Standard Terminal</span>
            <span className="sm:hidden">Standard</span>
          </button>
        </div>
      </div>

      {/* 2. MOBILE TAB SEGMENTED CONTROL (Visible below md; md+ renders side-by-side split) */}
      <div className="md:hidden bg-slate-900 px-2.5 py-2 border-b border-slate-800 grid grid-cols-3 gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setMobileTab('catalog')}
          className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mobileTab === 'catalog'
              ? 'bg-amber-500 text-slate-950 shadow-md'
              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <LayoutGrid className="w-4 h-4 shrink-0" />
          <span>Tiles</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('keypad')}
          className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mobileTab === 'keypad'
              ? 'bg-amber-500 text-slate-950 shadow-md'
              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <Calculator className="w-4 h-4 shrink-0" />
          <span>Keypad</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ui-number ${
            mobileTab === 'cart'
              ? 'bg-amber-500 text-slate-950 shadow-md'
              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <CreditCard className="w-4 h-4 shrink-0" />
          <span>Cart ({totalItemCount})</span>
        </button>
      </div>

      {/* 3. MAIN CONTENT BODY (Side-by-side dual-panel from md tablet upward) */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 md:overflow-hidden p-2.5 sm:p-3 gap-2.5 sm:gap-3">
        {/* LEFT / MAIN COLUMN (Product Tiles & Custom Keypad) */}
        <div
          className={`flex-1 flex-col min-w-0 min-h-0 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs md:overflow-hidden ${
            mobileTab === 'cart' ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* UNIFIED SEARCH, BARCODE SCANNER & TABLET SUB-MODE BAR */}
          <div className="p-2.5 sm:p-3 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0 relative rounded-t-2xl">
            {scanFlash && (
              <div className="absolute inset-0 bg-emerald-500/15 backdrop-blur-2xs rounded-t-2xl z-0 animate-pulse pointer-events-none" />
            )}

            <div className="relative z-10 flex items-center gap-2">
              <form onSubmit={handleUnifiedSearchSubmit} className="relative flex-1 min-w-0 flex items-center">
                <Search
                  className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors ${
                    scanFlash ? 'text-emerald-500 font-bold' : 'text-slate-400'
                  }`}
                />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search catalog or scan barcode / SKU..."
                  className={`w-full min-h-[44px] border rounded-xl py-2.5 pl-10 pr-24 text-xs sm:text-sm font-semibold focus:outline-none shadow-xs transition-all duration-200 ${
                    scanFlash
                      ? 'bg-emerald-50 dark:bg-emerald-950/80 border-emerald-500 text-emerald-900 dark:text-emerald-100 ring-4 ring-emerald-500/50 shadow-[0_0_20px_rgba(16,185,129,0.4)] scale-[1.01]'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:border-amber-500'
                  }`}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-20 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowScannerModal(true)}
                  className={`absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] px-3 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all shadow-xs ${
                    scanFlash
                      ? 'bg-emerald-500 text-slate-950 scale-105 shadow-[0_0_12px_rgba(16,185,129,0.6)]'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  }`}
                  title="Open Camera Barcode & QR Scanner"
                >
                  <Camera className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Scan</span>
                </button>
              </form>

              {/* Tablet (md to lg) Tiles / Keypad segmented switcher so Keypad never gets buried under tiles */}
              <div className="hidden md:flex xl:hidden items-center bg-slate-200/80 dark:bg-slate-900 p-1 rounded-xl border border-slate-300/70 dark:border-slate-700 shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => setTabletLeftMode('catalog')}
                  className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    tabletLeftMode === 'catalog'
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                  <span>Tiles</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTabletLeftMode('keypad')}
                  className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    tabletLeftMode === 'keypad'
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5 shrink-0" />
                  <span>Keypad</span>
                </button>
              </div>
            </div>

            {/* Scan / Keypad Toast Banner */}
            {scanToast && (
              <div
                role="status"
                className={`p-2 rounded-xl text-xs font-bold text-center flex items-center justify-center gap-2 transition-all duration-200 shadow-xs ${
                  scanToast.isSuccess
                    ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/15 border border-rose-500/40 text-rose-700 dark:text-rose-300'
                }`}
              >
                {scanToast.isSuccess ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
                )}
                <span>{scanToast.msg}</span>
              </div>
            )}
          </div>

          {/* CATEGORIES BAR (Shown whenever browsing tiles) */}
          <div
            className={`px-2.5 sm:px-3 py-2 bg-slate-100/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 items-center justify-between gap-2 shrink-0 ${
              mobileTab === 'keypad'
                ? 'hidden md:flex'
                : tabletLeftMode === 'keypad'
                ? 'flex md:hidden xl:flex'
                : 'flex'
            }`}
          >
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {cat === 'Favorites' ? '★ Favorites' : cat}
                </button>
              ))}
            </div>
            <span className="hidden sm:inline-block text-[11px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 ui-number">
              {filteredProducts.length} items
            </span>
          </div>

          {/* CONTENT AREA: TILES GRID & CUSTOM AMOUNT KEYPAD */}
          <div className="flex-1 min-h-0 flex flex-col xl:flex-row md:overflow-hidden">
            {/* CATALOG TILES VIEW */}
            <div
              className={`flex-1 min-w-0 min-h-0 md:overflow-y-auto p-2.5 sm:p-3 custom-scrollbar ${
                mobileTab === 'keypad'
                  ? 'hidden md:block'
                  : tabletLeftMode === 'keypad'
                  ? 'block md:hidden xl:block'
                  : 'block'
              } ${mobileTab !== 'cart' && posCart.length > 0 ? 'pb-24 md:pb-3' : ''}`}
            >
              {filteredProducts.length === 0 ? (
                <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 space-y-2.5">
                  <Package className="w-10 h-10 text-slate-300 dark:text-slate-600 stroke-1.5" />
                  <div>
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      {serverPosProducts !== null && activeProducts.length === 0
                        ? 'No POS products configured yet'
                        : 'No matching products found'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-xs">
                      {serverPosProducts !== null && activeProducts.length === 0
                        ? 'Add active POS products with stock in Product Workspace to ring them up here.'
                        : 'Clear your search query or switch back to all categories.'}
                    </p>
                  </div>
                  {(searchTerm || selectedCategory !== 'All') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchTerm('');
                        setSelectedCategory('All');
                      }}
                      className="min-h-[40px] px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black transition-colors cursor-pointer"
                    >
                      Show All Items
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-2.5 auto-rows-max">
                  {filteredProducts.map((product) => {
                    const defaultVariant = product.variants[0];
                    if (!defaultVariant) return null;

                    const hasMultipleVariants = product.variants.length > 1;
                    const totalStockAtBranch = product.variants.reduce(
                      (sum, v) => sum + getLocationStockForVariant(v, currentLocationId),
                      0
                    );
                    const totalCartQtyForProduct = product.variants.reduce(
                      (sum, v) => sum + (posCart.find((i) => i.variantId === v.id)?.quantity || 0),
                      0
                    );
                    const displayPrice = getEffectivePrice(defaultVariant);

                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => handleProductTileClick(product)}
                        className={`relative p-3 rounded-2xl border text-left flex flex-col justify-between min-h-[112px] transition-all active:scale-95 cursor-pointer select-none shadow-2xs ${
                          totalCartQtyForProduct > 0
                            ? 'bg-amber-500/10 border-amber-500/50 dark:bg-amber-950/30 text-slate-900 dark:text-white ring-2 ring-amber-500/40'
                            : 'bg-white dark:bg-slate-800/90 border-slate-200 dark:border-slate-700/80 hover:border-amber-400/70 text-slate-900 dark:text-white'
                        }`}
                      >
                        {totalCartQtyForProduct > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 bg-amber-500 text-slate-950 font-black text-[10px] sm:text-[11px] min-w-[22px] h-[22px] px-1 rounded-full flex items-center justify-center shadow-md ui-number">
                            {totalCartQtyForProduct}
                          </span>
                        )}

                        <div>
                          <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            <span className="truncate">{product.category}</span>
                            {hasMultipleVariants && (
                              <span className="text-amber-600 dark:text-amber-400 shrink-0 ui-number">
                                {product.variants.length} opts
                              </span>
                            )}
                          </div>
                          <h4 className="font-extrabold text-xs sm:text-[13px] text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug mt-0.5">
                            {product.name}
                          </h4>
                          <p
                            className={`text-[10px] font-semibold mt-1 ui-number ${
                              totalStockAtBranch > 0
                                ? 'text-slate-500 dark:text-slate-400'
                                : 'text-rose-500 dark:text-rose-400'
                            }`}
                          >
                            {totalStockAtBranch > 0 ? `${totalStockAtBranch} in stock` : 'Out of stock'}
                          </p>
                        </div>

                        <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-700/50">
                          <span className="font-mono font-black text-xs sm:text-sm text-amber-600 dark:text-amber-400 ui-number">
                            {formatCurrency(displayPrice)}
                          </span>
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center font-bold text-xs">
                            +
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* DUAL-MODE TOUCH KEYPAD: CASH TENDER CALCULATOR & SKU ENTRY */}
            <div
              className={`${
                mobileTab === 'keypad'
                  ? 'block'
                  : tabletLeftMode === 'keypad'
                  ? 'hidden md:block xl:block'
                  : 'hidden xl:block'
              } xl:w-[272px] 2xl:w-[296px] shrink-0 xl:border-l border-slate-200 dark:border-slate-800 md:overflow-y-auto custom-scrollbar p-2.5 sm:p-3 xl:bg-slate-50/70 xl:dark:bg-slate-800/25 ${
                mobileTab !== 'cart' && posCart.length > 0 ? 'pb-24 md:pb-3' : ''
              }`}
            >
              <div className="bg-slate-50 dark:bg-slate-800/60 xl:bg-transparent xl:dark:bg-transparent border xl:border-0 border-slate-200 dark:border-slate-700 rounded-2xl p-3 xl:p-0 flex flex-col justify-between max-w-md mx-auto">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h4 className="text-xs font-black uppercase text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Calculator className="w-4 h-4 text-amber-500 shrink-0" />
                      <span>Register Keypad</span>
                    </h4>
                  </div>

                  {/* Mode Switcher: Cash Tender vs SKU / Barcode */}
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/80 dark:bg-slate-900 rounded-xl border border-slate-300/70 dark:border-slate-700 mb-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setKeypadMode('tender');
                        setKeypadValue('');
                      }}
                      className={`min-h-[36px] px-2 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                        keypadMode === 'tender'
                          ? 'bg-amber-500 text-slate-950 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Cash Tender
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setKeypadMode('sku');
                        setKeypadValue('');
                      }}
                      className={`min-h-[36px] px-2 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                        keypadMode === 'sku'
                          ? 'bg-amber-500 text-slate-950 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      SKU / Barcode
                    </button>
                  </div>

                  {keypadMode === 'tender' ? (
                    <>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-snug">
                        Enter cash received from the customer to calculate change and complete a Cash sale.
                      </p>

                      {/* Cash Tender Display */}
                      <div className="bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 rounded-xl p-2.5 mb-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          <span>Cart Total Due:</span>
                          <span className="font-mono text-slate-900 dark:text-white ui-number">
                            {formatDisplayAmount(dueDisplayTotal)}
                          </span>
                        </div>

                        <div className="flex items-end justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleNumpadKey('C')}
                            disabled={!keypadValue}
                            className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold text-slate-500 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            Clear (C)
                          </button>
                          <div className="text-right">
                            <span className="text-[10px] text-slate-400 block font-bold uppercase">Cash Received</span>
                            <span className="text-xl font-black font-mono text-amber-600 dark:text-amber-400 ui-number">
                              {formatDisplayAmount(hasValidTenderInput ? parsedTenderDisplay : 0)}
                            </span>
                          </div>
                        </div>

                        {posCart.length > 0 && hasValidTenderInput && (
                          <div
                            className={`flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-slate-800 text-xs font-black ui-number ${
                              isTenderEnough
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            <span>{isTenderEnough ? 'Change Due:' : 'Shortfall:'}</span>
                            <span className="font-mono">
                              {formatDisplayAmount(isTenderEnough ? tenderChangeDueDisplay : tenderShortfallDisplay)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Preset Cash Tender Bills */}
                      <div className="grid grid-cols-4 gap-1.5 mb-2.5">
                        <button
                          type="button"
                          disabled={posCart.length === 0}
                          onClick={() => setKeypadValue(dueDisplayTotal.toFixed(2))}
                          className="min-h-[40px] py-1.5 px-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded-xl font-bold text-[11px] cursor-pointer disabled:opacity-40"
                        >
                          Exact
                        </button>
                        {[10, 20, 50].map((baseVal) => {
                          const presetDisplay = Math.round(convertCurrency(baseVal));
                          return (
                            <button
                              key={baseVal}
                              type="button"
                              onClick={() => setKeypadValue(presetDisplay.toFixed(2))}
                              className="min-h-[40px] py-1.5 px-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-xl font-bold text-[11px] cursor-pointer ui-number"
                            >
                              {formatDisplayAmount(presetDisplay)}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-snug">
                        Enter a product barcode or SKU without a hardware scanner to look up and add items to the cart.
                      </p>

                      {/* SKU Input Display */}
                      <div className="bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 rounded-xl p-2.5 mb-2.5 space-y-1.5">
                        <label htmlFor="quick-sale-sku-input" className="text-[10px] text-slate-400 font-bold block uppercase">
                          SKU or Barcode
                        </label>
                        <input
                          id="quick-sale-sku-input"
                          type="text"
                          value={keypadValue}
                          onChange={(e) => setKeypadValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSkuKeypadLookup();
                            }
                          }}
                          placeholder="e.g. 890123456"
                          className="w-full min-h-[36px] bg-transparent text-sm font-mono font-black text-slate-900 dark:text-white focus:outline-none border-b border-slate-200 dark:border-slate-800 pb-1"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleNumpadKey('C')}
                            disabled={!keypadValue}
                            className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold text-slate-500 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            Clear (C)
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {/* 3x4 Touch Numpad Grid */}
                  <div className="grid grid-cols-3 gap-1.5 font-mono">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', keypadMode === 'tender' ? '.' : '-', '0', 'DEL'].map((btn) => (
                      <button
                        key={btn}
                        type="button"
                        onClick={() => handleNumpadKey(btn)}
                        className="min-h-[46px] py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-extrabold text-sm rounded-xl border border-slate-200 dark:border-slate-700 active:scale-95 transition-all shadow-2xs cursor-pointer"
                      >
                        {btn}
                      </button>
                    ))}
                  </div>
                </div>

                {keypadMode === 'tender' && !isShiftOpen && (
                  <div className="mt-3 px-2.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-amber-800 dark:text-amber-300 font-semibold truncate">
                      Shift closed. Open shift to sell.
                    </span>
                    <button
                      type="button"
                      onClick={onOpenShift}
                      className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-lg shrink-0 cursor-pointer"
                    >
                      Open Shift
                    </button>
                  </div>
                )}

                {keypadMode === 'tender' && checkoutError && (
                  <div
                    role="alert"
                    className="mt-2.5 px-2.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-[11px] font-semibold break-words"
                  >
                    {checkoutError}
                  </div>
                )}

                {/* Primary Keypad Action */}
                {keypadMode === 'tender' ? (
                  <button
                    type="button"
                    onClick={() => void handleExpressCheckout('Cash', parsedTenderBaseUsd)}
                    disabled={!isShiftOpen || !isTenderEnough || isProcessingExpress}
                    className="w-full min-h-[46px] mt-3 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 shadow-md disabled:opacity-40 transition-all cursor-pointer ui-number"
                  >
                    <Banknote className="w-4 h-4 shrink-0" />
                    <span>
                      {isProcessingExpress
                        ? 'Processing...'
                        : posCart.length === 0
                        ? 'Add Items to Complete Sale'
                        : isTenderEnough
                        ? `Complete Cash Sale (Change ${formatDisplayAmount(tenderChangeDueDisplay)})`
                        : 'Enter Cash >= Total Due'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSkuKeypadLookup()}
                    disabled={!keypadValue.trim() || isLookingUpSku}
                    className="w-full min-h-[46px] mt-3 py-2.5 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 shadow-md disabled:opacity-40 transition-all cursor-pointer"
                  >
                    <Search className="w-4 h-4 shrink-0" />
                    <span>{isLookingUpSku ? 'Looking Up...' : 'Look Up & Add Item'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: EXPRESS CHECKOUT & CART PANEL */}
        <div
          className={`w-full md:w-[300px] lg:w-[320px] xl:w-[356px] 2xl:w-[388px] flex-col min-h-0 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs md:overflow-hidden shrink-0 ${
            mobileTab === 'cart' ? 'flex' : 'hidden md:flex'
          }`}
        >
          {/* Customer Bar */}
          <div className="p-3 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 rounded-t-2xl">
            <div className="flex items-center space-x-2 min-w-0">
              <User className="w-4 h-4 text-slate-400 shrink-0" />
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">Customer</span>
                <span className="text-xs font-black text-slate-900 dark:text-white truncate block">
                  {selectedPosCustomer ? selectedPosCustomer.name : 'Walk-in Retail Guest'}
                </span>
                {selectedPosCustomer && (
                  <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 block ui-number">
                    {selectedPosCustomer.tier} · {selectedPosCustomer.loyaltyPoints} pts
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {selectedPosCustomer && (
                <button
                  type="button"
                  onClick={() => setSelectedPosCustomer(null)}
                  className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-rose-500 flex items-center justify-center cursor-pointer"
                  aria-label="Remove attached customer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCustomerSearch(!showCustomerSearch)}
                className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                {selectedPosCustomer ? 'Change' : 'Attach'}
              </button>
            </div>
          </div>

          {/* Quick Customer Search Dropdown */}
          {showCustomerSearch && (
            <div className="p-2.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 space-y-1.5 max-h-52 overflow-y-auto shrink-0">
              <input
                type="text"
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
                placeholder="Filter by name, email, phone..."
                className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                onClick={() => {
                  setSelectedPosCustomer(null);
                  setShowCustomerSearch(false);
                  setCustomerQuery('');
                }}
                className="w-full min-h-[38px] text-left px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                ● Walk-in Retail Guest (Default)
              </button>
              {filteredCustomers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedPosCustomer(c);
                    setShowCustomerSearch(false);
                    setCustomerQuery('');
                  }}
                  className="w-full min-h-[38px] text-left px-2.5 py-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-200 hover:bg-amber-500/10 hover:text-amber-600 rounded-lg flex items-center justify-between cursor-pointer"
                >
                  <span className="truncate">{c.name}</span>
                  <span className="text-[10px] text-slate-400 shrink-0 ml-2">{c.tier}</span>
                </button>
              ))}
            </div>
          )}

          {/* CART ITEMS LIST */}
          <div className="flex-1 min-h-[160px] md:min-h-0 md:overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
            {posCart.length === 0 ? (
              <div className="h-full min-h-[160px] flex flex-col items-center justify-center text-center p-5 text-slate-400 space-y-2">
                <ShoppingBag className="w-10 h-10 stroke-1 opacity-40 text-slate-400" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Register Cart is Empty</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tap item tiles, scan a barcode, or use the keypad to ring up items.
                </p>
              </div>
            ) : (
              posCart.map((item) => {
                const lineTotal = item.price * item.quantity * (1 - (item.discountPercentage || 0) / 100);
                return (
                  <div
                    key={item.variantId}
                    className="p-2.5 sm:p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <h5 className="font-extrabold text-xs sm:text-[13px] text-slate-900 dark:text-white leading-snug line-clamp-2">
                          {item.productName}
                        </h5>
                        <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300 font-mono ui-number mt-0.5">
                          {item.variantName} · {formatCurrency(item.price)}
                        </p>
                      </div>
                      <span className="font-mono font-black text-xs sm:text-sm text-slate-900 dark:text-white ui-number shrink-0">
                        {formatCurrency(lineTotal)}
                      </span>
                    </div>

                    {/* Quantity Controls */}
                    <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70">
                      <button
                        type="button"
                        onClick={() => updatePosCartItemQty(item.variantId, item.quantity - 1)}
                        className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        aria-label={`Decrease quantity for ${item.productName}`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-7 text-center font-mono font-black text-xs text-slate-900 dark:text-white ui-number">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updatePosCartItemQty(item.variantId, item.quantity + 1)}
                        className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        aria-label={`Increase quantity for ${item.productName}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => removeFromPosCart(item.variantId)}
                        className="w-9 h-9 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center cursor-pointer ml-1"
                        aria-label={`Remove ${item.productName}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* CART TOTALS & EXPRESS CHECKOUT BUTTONS */}
          <div className="p-3 sm:p-3.5 bg-slate-900 text-white shrink-0 space-y-2.5 rounded-b-2xl">
            {/* Shift Closed Prompt */}
            {!isShiftOpen && (
              <div className="px-2.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-between gap-2 text-xs">
                <span className="text-amber-300 font-semibold flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Shift closed. Open shift to sell.</span>
                </span>
                <button
                  type="button"
                  onClick={onOpenShift}
                  className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-lg text-[11px] shrink-0 cursor-pointer"
                >
                  Open Shift
                </button>
              </div>
            )}

            {/* Server / Checkout Error Alert */}
            {checkoutError && (
              <div
                role="alert"
                className="px-2.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start justify-between gap-2"
              >
                <span className="leading-snug font-semibold break-words min-w-0 flex-1">{checkoutError}</span>
                <button
                  type="button"
                  onClick={() => setCheckoutError(null)}
                  className="text-rose-300 hover:text-white shrink-0 p-0.5 cursor-pointer"
                  aria-label="Dismiss checkout error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Totals Summary */}
            <div className="space-y-1 font-mono text-xs border-b border-slate-800 pb-2">
              <div className="flex justify-between text-slate-400">
                <span>Subtotal ({totalItemCount} items):</span>
                <span className="ui-number">{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Estimated Tax:</span>
                <span className="ui-number">{formatCurrency(tax)}</span>
              </div>
              <div className="flex justify-between text-sm sm:text-base font-black text-amber-400 pt-1">
                <span className="font-sans uppercase tracking-tight">TOTAL DUE:</span>
                <span className="ui-number">{formatCurrency(total)}</span>
              </div>
            </div>

            {/* ONE-TAP EXPRESS CASH TENDER KEYS */}
            <div>
              <span className="text-[10px] text-slate-400 uppercase font-black tracking-wider block mb-1.5">
                Fast Cash Tender Options
              </span>
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  disabled={posCart.length === 0 || isProcessingExpress || !isShiftOpen}
                  onClick={() => handleExpressCheckout('Cash', total)}
                  className="min-h-[40px] py-1.5 px-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-400 rounded-xl text-xs font-black transition-all active:scale-95 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Exact Cash
                </button>

                {[20, 50, 100].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={posCart.length === 0 || isProcessingExpress || !isShiftOpen || total > amt}
                    onClick={() => handleExpressCheckout('Cash', amt)}
                    className="min-h-[40px] py-1.5 px-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white rounded-xl text-xs font-black transition-all active:scale-95 disabled:opacity-30 cursor-pointer ui-number whitespace-nowrap"
                  >
                    ${amt} Cash
                  </button>
                ))}
              </div>
            </div>

            {/* BIG ACTION CHECKOUT BUTTONS */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={posCart.length === 0 || isProcessingExpress || !isShiftOpen}
                onClick={() => handleExpressCheckout('Credit Card')}
                className="min-h-[46px] py-2.5 px-2 bg-sky-600 hover:bg-sky-500 text-white rounded-2xl font-black text-xs flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                <CreditCard className="w-4 h-4 shrink-0" />
                <span className="truncate">{isProcessingExpress ? 'Saving...' : 'Card'}</span>
              </button>

              <button
                type="button"
                disabled={posCart.length === 0 || isProcessingExpress || !isShiftOpen}
                onClick={() => handleExpressCheckout('Mobile Money')}
                className="min-h-[46px] py-2.5 px-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-black text-xs flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                <Smartphone className="w-4 h-4 shrink-0" />
                <span className="truncate">Mobile</span>
              </button>

              <button
                type="button"
                disabled={posCart.length === 0 || isProcessingExpress || !isShiftOpen}
                onClick={() => handleExpressCheckout('Cash', total)}
                className="min-h-[46px] py-2.5 px-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-2xl flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                <Banknote className="w-4 h-4 shrink-0" />
                <span className="truncate">{isProcessingExpress ? 'Wait...' : 'Cash'}</span>
              </button>
            </div>

            {/* Clear Cart */}
            {posCart.length > 0 && (
              <button
                type="button"
                disabled={isProcessingExpress}
                onClick={() => {
                  clearPosCart();
                  setCheckoutError(null);
                }}
                className="w-full min-h-[38px] text-center text-xs text-slate-400 hover:text-rose-400 font-bold uppercase tracking-wider cursor-pointer rounded-xl hover:bg-slate-800/70 transition-colors disabled:opacity-40"
              >
                Clear Cart
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4. MOBILE DOCKED EXPRESS CHECKOUT BOTTOM BAR (Anchored cleanly above bottom nav on screens < md) */}
      {mobileTab !== 'cart' && posCart.length > 0 && (
        <div className="fixed bottom-[68px] inset-x-3 sm:inset-x-6 md:hidden z-30 bg-slate-900 border border-slate-700 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 shadow-2xl">
          <div className="min-w-0">
            <span className="text-[10px] text-slate-400 font-bold uppercase block">Active Cart Total</span>
            <span className="text-xs sm:text-sm font-black text-amber-400 font-mono ui-number truncate block">
              {totalItemCount} {totalItemCount === 1 ? 'item' : 'items'} · {formatCurrency(total)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileTab('cart')}
            className="min-h-[40px] px-3.5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs flex items-center gap-1.5 shadow-lg active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Express Pay</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 5. MULTI-VARIANT PICKER MODAL */}
      <Modal
        isOpen={Boolean(variantPickerProduct)}
        onClose={() => setVariantPickerProduct(null)}
        title={variantPickerProduct ? `Select Option · ${variantPickerProduct.name}` : 'Select Variant'}
        size="sm"
      >
        {variantPickerProduct && (
          <div className="space-y-2">
            {variantPickerProduct.variants.map((variant) => {
              const stock = getLocationStockForVariant(variant, currentLocationId);
              const qtyInCart = posCart.find((i) => i.variantId === variant.id)?.quantity || 0;
              return (
                <button
                  key={variant.id}
                  type="button"
                  onClick={() => {
                    addToPosCart(variantPickerProduct, variant);
                    setCheckoutError(null);
                    setVariantPickerProduct(null);
                  }}
                  className="w-full min-h-[56px] p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {variant.name}
                      </span>
                      {qtyInCart > 0 && (
                        <span className="text-[11px] font-black text-amber-600 dark:text-amber-400 ui-number">
                          ({qtyInCart} in cart)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono ui-number truncate">
                      {variant.sku} ·{' '}
                      <span className={stock > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                        {stock > 0 ? `${stock} in stock` : 'Out of stock'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-black text-sm text-amber-600 dark:text-amber-400 ui-number">
                      {formatCurrency(getEffectivePrice(variant))}
                    </span>
                    <span className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-black">
                      <Plus className="w-4 h-4" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Modal>

      {/* 6. COMPLETED ORDER & CHANGE DUE EXPRESS MODAL */}
      <Modal
        isOpen={Boolean(completedOrder)}
        onClose={handleDismissCompletedOrder}
        title={completedOrder ? `Express Sale Complete · #${completedOrder.orderNumber}` : 'Sale Complete'}
        size="sm"
      >
        {completedOrder && (
          <div className="text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div>
              <span className="text-xs font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                Express Transaction Recorded
              </span>
              <h3 className="text-lg font-black text-slate-900 dark:text-white mt-1 ui-number">
                Order #{completedOrder.orderNumber}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Processed at {currentLocation.name} by {posShift.cashierName}.
              </p>
            </div>

            <div className="p-3.5 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl space-y-2 font-mono ui-number">
              <div className="flex justify-between text-slate-500 dark:text-slate-400 text-xs">
                <span>Total Charge:</span>
                <span>{formatCurrency(completedOrder.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-slate-500 dark:text-slate-400 text-xs">
                <span>Tender Amount:</span>
                <span>{formatCurrency(lastTendered ?? completedOrder.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-base font-black text-emerald-600 dark:text-emerald-400 pt-2 border-t border-slate-200 dark:border-slate-700">
                <span>CHANGE DUE:</span>
                <span>{formatCurrency(lastChangeDue ?? 0)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handlePrintCompletedReceipt}
                className="min-h-[44px] py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200 dark:border-slate-700"
              >
                <Receipt className="w-4 h-4" />
                <span>Print Receipt</span>
              </button>

              <button
                type="button"
                onClick={handleDismissCompletedOrder}
                className="min-h-[44px] py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-2xl font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>Next Customer</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 7. BARCODE & QR CODE SCANNER MODAL */}
      <BarcodeQrScannerModal
        isOpen={showScannerModal}
        onClose={() => setShowScannerModal(false)}
        onScanResult={handleBarcodeOrQrScan}
      />
    </div>
  );
};
