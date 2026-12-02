import React, { useState, useMemo } from 'react';
import {
  DollarSign,
  TrendingUp,
  Boxes,
  AlertTriangle,
  ArrowUpRight,
  Monitor,
  ArrowRight,
  Truck,
  Download,
  RefreshCw,
  Building2,
  PieChart as PieChartIcon,
  BarChart3,
  Sparkles,
  ChevronRight,
  Activity,
  Hourglass,
  Trash2,
  X,
} from 'lucide-react';
import { useCommerce } from '../../context/CommerceContext';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { AdvancedAnalyticsView } from './AdvancedAnalyticsView';

interface DashboardProps {
  setActiveTab: (tab: string) => void;
}

type TimeframeOption = 'today' | '7days' | '30days' | 'ytd';
type ViewModeOption = 'summary' | 'analytics' | 'locations' | 'channels' | 'audit';

export const ExecutiveDashboard: React.FC<DashboardProps> = ({ setActiveTab }) => {
  const {
    currentRole,
    products,
    orders,
    formatCurrency,
    stockMovements,
    locations,
    getTotalStockForVariant,
    batchLots,
    disposeExpiredBatch,
  } = useCommerce();

  // Interactive Controls
  const [timeframe, setTimeframe] = useState<TimeframeOption>('7days');
  const [viewMode, setViewMode] = useState<ViewModeOption>('summary');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastSyncedTime, setLastSyncedTime] = useState<string>('Just now');
  const [orderChannelFilter, setOrderChannelFilter] = useState<'all' | 'POS' | 'ECOMMERCE'>('all');
  const [chartMetric, setChartMetric] = useState<'revenue' | 'volume'>('revenue');
  const [dismissedBatchAlertIds, setDismissedBatchAlertIds] = useState<string[]>(() => {
    try {
      const saved = sessionStorage.getItem('exec_dashboard_dismissed_batch_alerts');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const handleDismissBatchAlert = (lotId: string) => {
    setDismissedBatchAlertIds((prev) => {
      if (prev.includes(lotId)) return prev;
      const next = [...prev, lotId];
      try {
        sessionStorage.setItem('exec_dashboard_dismissed_batch_alerts', JSON.stringify(next));
      } catch {
        // Ignore storage errors in restricted environments
      }
      return next;
    });
  };

  // Expiring & Expired Batch Lots Alert Calculation for Inventory Manager
  const expiringBatchAlerts = useMemo(() => {
    const now = Date.now();
    const expiredLots: Array<any> = [];
    const expiringSoonLots: Array<any> = [];

    (batchLots || []).forEach((lot) => {
      if (lot.remainingQuantity <= 0) return;
      if (dismissedBatchAlertIds.includes(lot.id)) return;
      const expTime = new Date(lot.expiryDate).getTime();
      const daysLeft = Math.ceil((expTime - now) / (1000 * 60 * 60 * 24));
      const value = lot.remainingQuantity * lot.unitCost;

      if (daysLeft <= 0) {
        expiredLots.push({ ...lot, daysLeft, value });
      } else if (daysLeft <= 45) {
        expiringSoonLots.push({ ...lot, daysLeft, value });
      }
    });

    const totalAtRiskCount = expiredLots.length + expiringSoonLots.length;
    const totalAtRiskValue = [...expiredLots, ...expiringSoonLots].reduce((sum, l) => sum + l.value, 0);

    return {
      expiredLots,
      expiringSoonLots,
      totalAtRiskCount,
      totalAtRiskValue,
    };
  }, [batchLots, dismissedBatchAlertIds]);

  // Trigger manual refresh simulation
  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => {
      setIsRefreshing(false);
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setLastSyncedTime(timeStr);
    }, 600);
  };

  // Export CSV function
  const handleExportCSV = () => {
    const headers = ['Order Number', 'Date', 'Customer', 'Source/Channel', 'Payment Status', 'Fulfillment Status', 'Total Amount'];
    const rows = orders.map((o) => [
      o.orderNumber,
      o.createdAt ? new Date(o.createdAt).toLocaleDateString() : 'N/A',
      `"${o.customerName || 'Guest'}"`,
      o.source,
      o.paymentStatus,
      o.status,
      o.totalAmount.toFixed(2),
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Executive_Commerce_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Core Metrics calculations
  const totalRevenue = useMemo(() => {
    return orders.reduce((sum, o) => sum + (o.paymentStatus === 'Paid' ? o.totalAmount : 0), 0);
  }, [orders]);

  const posRevenue = useMemo(() => {
    return orders.filter((o) => o.source === 'POS' && o.paymentStatus === 'Paid').reduce((sum, o) => sum + o.totalAmount, 0);
  }, [orders]);

  const ecomRevenue = useMemo(() => {
    return orders.filter((o) => o.source === 'ECOMMERCE' && o.paymentStatus === 'Paid').reduce((sum, o) => sum + o.totalAmount, 0);
  }, [orders]);

  // Calculate COGS and Gross Profit
  const totalCOGS = useMemo(() => {
    let cogs = 0;
    orders.forEach((o) => {
      if (o.paymentStatus === 'Paid') {
        o.items.forEach((item) => {
          cogs += (item.costPrice ?? 0) * item.quantity;
        });
      }
    });
    return cogs;
  }, [orders]);

  const grossProfit = totalRevenue - totalCOGS;
  const profitMarginPercent = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;

  // Inventory Metrics
  const { totalInventoryUnits, totalInventoryValuationCost, lowStockVariantsCount, outOfStockVariantsCount } = useMemo(() => {
    let units = 0;
    let costVal = 0;
    let lowCount = 0;
    let outCount = 0;

    products.forEach((prod) => {
      prod.variants.forEach((v) => {
        const stock = getTotalStockForVariant(v);
        units += stock;
        costVal += stock * v.costPrice;
        if (stock === 0) {
          outCount++;
        } else if (stock <= v.lowStockThreshold) {
          lowCount++;
        }
      });
    });

    return {
      totalInventoryUnits: units,
      totalInventoryValuationCost: costVal,
      lowStockVariantsCount: lowCount,
      outOfStockVariantsCount: outCount,
    };
  }, [products, getTotalStockForVariant]);

  // Fulfillment Pipeline
  const pendingFulfillmentOrders = useMemo(() => {
    return orders.filter((o) => o.status === 'Stock Reserved' || o.status === 'Picking' || o.status === 'Packed');
  }, [orders]);

  const completedOrders = useMemo(() => {
    return orders.filter((o) => o.status === 'Completed' || o.status === 'Delivered');
  }, [orders]);

  const fulfillmentEligibleOrders = orders.filter((o) => o.status !== 'Cancelled' && o.status !== 'Refunded');
  const fulfillmentRate = fulfillmentEligibleOrders.length > 0
    ? Math.round((completedOrders.filter((o) => o.status !== 'Cancelled' && o.status !== 'Refunded').length / fulfillmentEligibleOrders.length) * 100)
    : 100;
  const paidOrderCount = orders.filter((o) => o.paymentStatus === 'Paid').length;
  const averageOrderValue = paidOrderCount > 0 ? totalRevenue / paidOrderCount : 0;

  // Multi-location breakdown stats
  const locationStats = useMemo(() => {
    return locations.map((loc) => {
      let locStock = 0;
      let locValuation = 0;
      products.forEach((p) => {
        p.variants.forEach((v) => {
          const qty = v.stockByLocation[loc.id] || 0;
          locStock += qty;
          locValuation += qty * v.costPrice;
        });
      });

      const locRevenue = orders
        .filter((o) => o.paymentStatus === 'Paid' && (o.locationId === loc.id || (o.source === 'POS' && loc.id === 'loc-store-downtown')))
        .reduce((sum, o) => sum + o.totalAmount, 0);

      return {
        ...loc,
        totalStock: locStock,
        valuationCost: locValuation,
        revenue: locRevenue,
      };
    });
  }, [locations, products, orders]);

  // Revenue trend derived from real orders
  const revenueTrendData = useMemo(() => {
    const now = new Date();
    const paidOrders = orders.filter((o) => o.paymentStatus === 'Paid' && o.createdAt);
    const labels = timeframe === 'today'
      ? Array.from({ length: 6 }, (_, i) => String(8 + i * 2).padStart(2, '0') + ':00')
      : timeframe === '30days'
      ? ['Week 1', 'Week 2', 'Week 3', 'Week 4']
      : timeframe === 'ytd'
      ? ['Q1', 'Q2', 'Q3', 'Q4']
      : Array.from({ length: 7 }, (_, i) => {
          const d = new Date(now);
          d.setDate(now.getDate() - (6 - i));
          return d.toLocaleDateString(undefined, { weekday: 'short' });
        });

    const result = labels.map((period) => ({ period, pos: 0, online: 0, total: 0, volume: 0 }));
    paidOrders.forEach((order) => {
      const date = new Date(order.createdAt!);
      let index = 0;
      if (timeframe === 'today') {
        if (date.toDateString() !== now.toDateString()) return;
        const hour = date.getHours();
        if (hour < 8 || hour >= 20) return;
        index = Math.floor((hour - 8) / 2);
      } else if (timeframe === '30days') {
        const daysAgo = Math.floor((now.getTime() - date.getTime()) / 86400000);
        if (daysAgo < 0 || daysAgo >= 30) return;
        index = Math.min(3, Math.floor((29 - daysAgo) / 7));
      } else if (timeframe === 'ytd') {
        if (date.getFullYear() !== now.getFullYear()) return;
        index = Math.min(3, Math.floor(date.getMonth() / 3));
      } else {
        const daysAgo = Math.floor((now.getTime() - date.getTime()) / 86400000);
        if (daysAgo < 0 || daysAgo >= 7) return;
        index = 6 - daysAgo;
      }
      const amount = Number(order.totalAmount) || 0;
      result[index].total += amount;
      result[index].volume += 1;
      if (order.source === 'POS') result[index].pos += amount;
      else if (order.source === 'ECOMMERCE') result[index].online += amount;
    });
    return result;
  }, [orders, timeframe]);

  const channelSplitData = [
    { name: 'POS Retail In-Store', value: posRevenue, color: '#0284c7' },
    { name: 'Online Storefront', value: ecomRevenue, color: '#6366f1' },
  ];

  // Payment breakdown derived from recorded payments on paid orders
  const paymentMethodData = useMemo(() => {
    const totals = new Map<string, number>();
    let grandTotal = 0;
    orders.filter((o) => o.paymentStatus === 'Paid').forEach((order) => {
      order.payments.forEach((payment) => {
        const amt = Number(payment.amount) || 0;
        grandTotal += amt;
        totals.set(payment.method, (totals.get(payment.method) || 0) + amt);
      });
    });
    return Array.from(totals.entries())
      .map(([name, amount]) => ({
        name,
        amount,
        sharePercent: grandTotal > 0 ? Math.round((amount / grandTotal) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [orders]);

  // Filtered orders for table display
  const filteredOrders = useMemo(() => {
    if (orderChannelFilter === 'all') return orders;
    return orders.filter((o) => o.source === orderChannelFilter);
  }, [orders, orderChannelFilter]);

  const streamLimit = viewMode === 'audit' ? 12 : 5;

  return (
    <div className="space-y-5 sm:space-y-6 lg:space-y-7 animate-in fade-in duration-300 pb-10 min-w-0">
      {/* 1. EXECUTIVE HEADER & ACTION CONTROLS */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl p-4 sm:p-6 xl:p-7 border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 sm:gap-5">
        <div className="space-y-1.5 min-w-0">
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-black text-slate-900 dark:text-white tracking-tight text-balance">
            Executive Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>Omnichannel Sales Velocity &amp; Inventory Control</span>
            <span aria-hidden="true">·</span>
            <span>
              Role: <strong className="text-sky-600 dark:text-sky-400 font-bold">{currentRole}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-500 dark:text-slate-400 ui-number">Synced {lastSyncedTime}</span>
          </p>
        </div>

        {/* Toolbar & Filter Options */}
        <div className="w-full xl:w-auto flex flex-col sm:flex-row sm:items-center justify-between xl:justify-end gap-2.5 shrink-0">
          {/* Timeframe Selector */}
          <div
            role="group"
            aria-label="Dashboard timeframe"
            className="w-full sm:w-auto grid grid-cols-4 sm:inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
          >
            {(['today', '7days', '30days', 'ytd'] as TimeframeOption[]).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`min-h-[44px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap text-center text-[11px] sm:text-xs ${
                  timeframe === tf
                    ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tf === 'today' ? 'Today' : tf === '7days' ? '7 Days' : tf === '30days' ? '30 Days' : 'YTD'}
              </button>
            ))}
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-3 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors border border-slate-200/80 dark:border-slate-700 cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold whitespace-nowrap"
              title="Refresh Dashboard Data"
              aria-label="Refresh Dashboard Data"
            >
              <RefreshCw className={`w-4 h-4 shrink-0 ${isRefreshing ? 'animate-spin text-sky-500' : ''}`} />
              <span className="sm:hidden">Sync</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="min-h-[44px] px-3 sm:px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-all border border-slate-200/80 dark:border-slate-700 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-sky-500 shrink-0" />
              <span className="sm:hidden">CSV</span>
              <span className="hidden sm:inline">Export Brief</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('pos')}
              className="min-h-[44px] px-3 sm:px-4 py-2 bg-gradient-to-r from-sky-600 to-indigo-600 hover:opacity-95 text-white rounded-xl text-xs font-extrabold shadow-md shadow-sky-600/20 flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
            >
              <Monitor className="w-4 h-4 shrink-0" />
              <span>Open POS</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. TOP 4 EXECUTIVE KPI CARDS (2-COL MOBILE & TABLET, 4-COL DESKTOP) */}
      <section aria-label="Key performance indicators" className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4 lg:gap-5">
        {/* KPI 1: Gross Revenue */}
        <div className="p-3 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between min-w-0 hover:border-sky-500/40 transition-all">
          <div className="space-y-1.5 sm:space-y-2">
            <div className="flex items-center justify-between text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-bold gap-1.5 sm:gap-2">
              <span className="uppercase tracking-wider truncate">Gross Sales</span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-sky-500/10 text-sky-500 flex items-center justify-center shrink-0">
                <DollarSign className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-1 sm:gap-2">
              <span className="text-base sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight ui-number truncate">
                {formatCurrency(totalRevenue)}
              </span>
              <span className="text-[10px] sm:text-[11px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5 shrink-0">
                <ArrowUpRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> Live
              </span>
            </div>
          </div>
          <div className="pt-2.5 sm:pt-3 border-t border-slate-100 dark:border-slate-800/80 mt-2.5 sm:mt-3.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between text-[10px] sm:text-[11px] gap-x-3 gap-y-0.5">
            <span className="text-slate-500 dark:text-slate-400 truncate">
              POS: <strong className="text-slate-800 dark:text-slate-200 ui-number">{formatCurrency(posRevenue)}</strong>
            </span>
            <span className="text-slate-500 dark:text-slate-400 truncate">
              Online: <strong className="text-slate-800 dark:text-slate-200 ui-number">{formatCurrency(ecomRevenue)}</strong>
            </span>
          </div>
        </div>

        {/* KPI 2: Net Profit Margin */}
        <div className="p-3 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between min-w-0 hover:border-emerald-500/40 transition-all">
          <div className="space-y-1.5 sm:space-y-2">
            <div className="flex items-center justify-between text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-bold gap-1.5 sm:gap-2">
              <span className="uppercase tracking-wider truncate">Gross Profit</span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
                <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-1 sm:gap-2">
              <span className="text-base sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight ui-number truncate">
                {formatCurrency(grossProfit)}
              </span>
              <span className="text-[10px] sm:text-[11px] font-bold text-emerald-600 dark:text-emerald-400 ui-number shrink-0">
                {profitMarginPercent.toFixed(0)}% Margin
              </span>
            </div>
          </div>
          <div className="pt-2.5 sm:pt-3 border-t border-slate-100 dark:border-slate-800/80 mt-2.5 sm:mt-3.5 flex items-center justify-between text-[10px] sm:text-[11px] gap-1.5">
            <span className="text-slate-500 dark:text-slate-400 truncate ui-number">COGS: {formatCurrency(totalCOGS)}</span>
            <button
              type="button"
              onClick={() => setActiveTab('finance')}
              className="min-h-[36px] px-1.5 sm:px-2 -mr-1.5 sm:-mr-2 rounded-lg text-sky-600 dark:text-sky-400 font-bold hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer shrink-0 inline-flex items-center whitespace-nowrap"
            >
              P&amp;L →
            </button>
          </div>
        </div>

        {/* KPI 3: Inventory Valuation */}
        <div className="p-3 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between min-w-0 hover:border-indigo-500/40 transition-all">
          <div className="space-y-1.5 sm:space-y-2">
            <div className="flex items-center justify-between text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-bold gap-1.5 sm:gap-2">
              <span className="uppercase tracking-wider truncate">Inventory Value</span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
                <Boxes className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-base sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight ui-number truncate">
                {formatCurrency(totalInventoryValuationCost)}
              </span>
            </div>
          </div>
          <div className="pt-2.5 sm:pt-3 border-t border-slate-100 dark:border-slate-800/80 mt-2.5 sm:mt-3.5 flex items-center justify-between text-[10px] sm:text-[11px] gap-1.5">
            <span className="text-slate-500 dark:text-slate-400 truncate ui-number">
              {totalInventoryUnits.toLocaleString()} Units
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('stock')}
              className="min-h-[36px] px-1.5 sm:px-2 -mr-1.5 sm:-mr-2 rounded-lg text-sky-600 dark:text-sky-400 font-bold hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer shrink-0 inline-flex items-center whitespace-nowrap"
            >
              Stock →
            </button>
          </div>
        </div>

        {/* KPI 4: Fulfillment Pipeline & Low Stock Alerts */}
        <div className="p-3 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between min-w-0 hover:border-amber-500/40 transition-all">
          <div className="space-y-1.5 sm:space-y-2">
            <div className="flex items-center justify-between text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-bold gap-1.5 sm:gap-2">
              <span className="uppercase tracking-wider truncate">Pipeline &amp; Alerts</span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                <Truck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-1 sm:gap-2">
              <div className="min-w-0">
                <span className="text-base sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight ui-number">
                  {pendingFulfillmentOrders.length}
                </span>
                <span className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 ml-1">Pending</span>
              </div>
              {(lowStockVariantsCount > 0 || outOfStockVariantsCount > 0) && (
                <span className="text-[10px] sm:text-[11px] font-bold text-rose-600 dark:text-rose-400 inline-flex items-center gap-0.5 shrink-0">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span className="ui-number">{lowStockVariantsCount + outOfStockVariantsCount} Alert</span>
                </span>
              )}
            </div>
          </div>
          <div className="pt-2.5 sm:pt-3 border-t border-slate-100 dark:border-slate-800/80 mt-2.5 sm:mt-3.5 flex items-center justify-between text-[10px] sm:text-[11px] gap-1.5">
            <span className="text-slate-500 dark:text-slate-400 truncate ui-number">{fulfillmentRate}% Fulfilled</span>
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className="min-h-[36px] px-1.5 sm:px-2 -mr-1.5 sm:-mr-2 rounded-lg text-sky-600 dark:text-sky-400 font-bold hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer shrink-0 inline-flex items-center whitespace-nowrap"
            >
              Fulfill →
            </button>
          </div>
        </div>
      </section>

      {/* 2.5 INVENTORY MANAGER EXPIRING SOON STOCK ALERTS (TEMPORAL DISMISSIBLE NOTICES) */}
      {expiringBatchAlerts.totalAtRiskCount > 0 && (
        <section
          aria-label="Expiring soon stock alerts"
          className="bg-gradient-to-r from-amber-500/10 via-rose-500/10 to-orange-500/10 border border-amber-500/30 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center space-x-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/30 shrink-0">
                <Hourglass className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    Expiring Soon Stock Alerts
                  </h3>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span className="text-xs font-bold text-rose-600 dark:text-rose-400 ui-number">
                    {expiringBatchAlerts.totalAtRiskCount} Active {expiringBatchAlerts.totalAtRiskCount === 1 ? 'Notice' : 'Notices'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Automated shelf-life &amp; FEFO radar:{' '}
                  <strong className="text-rose-600 dark:text-rose-400 font-bold">{expiringBatchAlerts.expiredLots.length} expired</strong>{' '}
                  and{' '}
                  <strong className="text-amber-600 dark:text-amber-400 font-bold">{expiringBatchAlerts.expiringSoonLots.length} expiring within 45 days</strong>.
                  At-risk valuation: <strong className="ui-number">{formatCurrency(expiringBatchAlerts.totalAtRiskValue)}</strong>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('stock')}
              className="w-full md:w-auto min-h-[44px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 transition-colors shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span>Manage Batch Registry</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {[...expiringBatchAlerts.expiredLots, ...expiringBatchAlerts.expiringSoonLots].slice(0, 6).map((lot) => {
              const isExpired = lot.daysLeft <= 0;
              return (
                <div
                  key={lot.id}
                  className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between space-y-2.5 min-w-0"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          {lot.batchNumber}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                        <span
                          className={`text-[11px] font-bold whitespace-nowrap ${
                            isExpired
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isExpired ? `Expired (${Math.abs(lot.daysLeft)}d ago)` : `Expiring in ${lot.daysLeft}d`}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1 mt-1">{lot.productName}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{lot.locationName}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDismissBatchAlert(lot.id)}
                      className="min-h-[36px] min-w-[36px] -mt-1 -mr-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      aria-label={`Close alert for ${lot.batchNumber}`}
                      title="Close notice"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-100 dark:border-slate-800 gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 ui-number truncate">
                      {lot.remainingQuantity} units ({formatCurrency(lot.value)})
                    </span>
                    {isExpired && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Dispose and write off ${lot.remainingQuantity} expired units of ${lot.batchNumber}?`)) {
                            disposeExpiredBatch(lot.id, 'Disposed from Dashboard Alert');
                          }
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Dispose</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. EXECUTIVE VIEW TABS (HORIZONTALLY SCROLLABLE ON MOBILE, SINGLE ALIGNED ROW) */}
      <div
        role="tablist"
        aria-label="Executive dashboard views"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x snap-proximity touch-pan-x bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'summary'}
          onClick={() => setViewMode('summary')}
          className={`shrink-0 snap-start min-h-[44px] px-3 sm:px-3.5 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            viewMode === 'summary'
              ? 'bg-sky-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60'
          }`}
        >
          <BarChart3 className="w-4 h-4 shrink-0" />
          <span>Executive Summary</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'analytics'}
          onClick={() => setViewMode('analytics')}
          className={`shrink-0 snap-start min-h-[44px] px-3 sm:px-3.5 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            viewMode === 'analytics'
              ? 'bg-sky-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60'
          }`}
        >
          <Sparkles className={`w-4 h-4 shrink-0 ${viewMode === 'analytics' ? 'text-white' : 'text-sky-500'}`} />
          <span>Advanced Analytics</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'locations'}
          onClick={() => setViewMode('locations')}
          className={`shrink-0 snap-start min-h-[44px] px-3 sm:px-3.5 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            viewMode === 'locations'
              ? 'bg-sky-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60'
          }`}
        >
          <Building2 className="w-4 h-4 shrink-0" />
          <span className="ui-number">Locations ({locations.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'channels'}
          onClick={() => setViewMode('channels')}
          className={`shrink-0 snap-start min-h-[44px] px-3 sm:px-3.5 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            viewMode === 'channels'
              ? 'bg-sky-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60'
          }`}
        >
          <PieChartIcon className="w-4 h-4 shrink-0" />
          <span>Channel Mix</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'audit'}
          onClick={() => setViewMode('audit')}
          className={`shrink-0 snap-start min-h-[44px] px-3 sm:px-3.5 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            viewMode === 'audit'
              ? 'bg-sky-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60'
          }`}
        >
          <Activity className="w-4 h-4 shrink-0" />
          <span className="ui-number">Audit Stream ({stockMovements.length})</span>
        </button>
      </div>

      {/* ADVANCED ANALYTICS VIEW MODE */}
      {viewMode === 'analytics' && <AdvancedAnalyticsView />}

      {/* 4. MAIN SUMMARY VIEW MODE */}
      {(viewMode === 'summary' || viewMode === 'channels') && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-6">
          {/* Revenue Velocity Chart (8 cols on xl desktop, full width on mobile & tablet) */}
          <div className="xl:col-span-8 min-w-0 bg-white dark:bg-slate-900 p-4 sm:p-6 xl:p-7 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div className="min-w-0">
                <h3 className="font-extrabold text-base text-slate-900 dark:text-white tracking-tight">
                  Revenue Velocity &amp; Channel Comparison
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Real-time sales tracking across POS Retail Stores and E-Commerce
                </p>
              </div>

              <div className="p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 grid grid-cols-2 sm:inline-flex text-[11px] font-bold shrink-0">
                <button
                  type="button"
                  onClick={() => setChartMetric('revenue')}
                  className={`min-h-[40px] sm:min-h-[36px] px-3 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    chartMetric === 'revenue'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Revenue ($)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('volume')}
                  className={`min-h-[40px] sm:min-h-[36px] px-3 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    chartMetric === 'volume'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Order Volume
                </button>
              </div>
            </div>

            {/* Area Chart Container */}
            <div className="h-56 sm:h-72 xl:h-80 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueTrendData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="posColor" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0284c7" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#0284c7" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="ecomColor" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="period" stroke="#94a3b8" fontSize={11} tickLine={false} />
                  <YAxis
                    width={52}
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={(v) => {
                      const num = Number(v) || 0;
                      if (chartMetric !== 'revenue') return String(num);
                      if (Math.abs(num) >= 1000) return `$${(num / 1000).toFixed(1)}k`;
                      return `$${num}`;
                    }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '12px',
                      color: '#ffffff',
                      fontSize: '12px',
                    }}
                    formatter={(val: any) => [chartMetric === 'revenue' ? formatCurrency(Number(val)) : `${val} orders`, '']}
                  />
                  {chartMetric === 'revenue' ? (
                    <>
                      <Area type="monotone" dataKey="pos" stroke="#0284c7" strokeWidth={2.5} fillOpacity={1} fill="url(#posColor)" name="POS Retail" />
                      <Area type="monotone" dataKey="online" stroke="#6366f1" strokeWidth={2.5} fillOpacity={1} fill="url(#ecomColor)" name="E-Commerce" />
                    </>
                  ) : (
                    <Area type="monotone" dataKey="volume" stroke="#10b981" strokeWidth={2.5} fillOpacity={1} fill="url(#posColor)" name="Orders Count" />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Legend & Channel Total Footer */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-4 mt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-300 ui-number">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-600 shrink-0" />
                  POS Retail ({formatCurrency(posRevenue)})
                </span>
                <span className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-300 ui-number">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 shrink-0" />
                  E-Commerce ({formatCurrency(ecomRevenue)})
                </span>
              </div>
              <span className="text-slate-500 dark:text-slate-400 font-medium ui-number">
                AOV: <strong className="text-slate-900 dark:text-white font-black">{formatCurrency(averageOrderValue)}</strong>
              </span>
            </div>
          </div>

          {/* Channel Mix & Payment Gateway (4 cols on xl desktop, 2-col internal layout on tablet) */}
          <div className="xl:col-span-4 min-w-0 bg-white dark:bg-slate-900 p-4 sm:p-6 xl:p-7 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-5 items-center">
              <div className="min-w-0">
                <h3 className="font-extrabold text-base text-slate-900 dark:text-white tracking-tight mb-1">
                  Channel &amp; Payment Mix
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  Gross sales volume split across channels
                </p>

                <div className="h-44 sm:h-48 w-full min-w-0 flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={channelSplitData}
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={72}
                        paddingAngle={5}
                        dataKey="value"
                      >
                        {channelSplitData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', color: '#fff', fontSize: '12px' }}
                        formatter={(v: any) => [formatCurrency(Number(v)), '']}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="space-y-4 min-w-0">
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 gap-2">
                    <span className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 min-w-0 truncate">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-600 shrink-0" />
                      <span className="truncate">POS Retail</span>
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white ui-number shrink-0">{formatCurrency(posRevenue)}</span>
                  </div>
                  <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 gap-2">
                    <span className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 min-w-0 truncate">
                      <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 shrink-0" />
                      <span className="truncate">Storefront</span>
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white ui-number shrink-0">{formatCurrency(ecomRevenue)}</span>
                  </div>
                </div>

                {/* Payment Method Distribution */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                    Preferred Payment Methods
                  </span>
                  {paymentMethodData.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">No recorded payments in current period.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      {paymentMethodData.map((pm) => (
                        <div key={pm.name} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 gap-2 min-w-0">
                          <span className="text-slate-700 dark:text-slate-300 font-medium truncate">{pm.name}</span>
                          <strong className="text-slate-900 dark:text-white ui-number shrink-0">
                            {pm.sharePercent}%
                          </strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. MULTI-LOCATION BRANCH MATRIX VIEW */}
      {(viewMode === 'locations' || viewMode === 'summary') && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-black text-base sm:text-lg text-slate-900 dark:text-white tracking-tight">
                Branch Location &amp; Stock Hub Matrix
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Connected retail outlets, distribution centers, and warehouses
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('stock')}
              className="self-start sm:self-auto text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1 cursor-pointer min-h-[40px]"
            >
              <span>Manage Locations &amp; Bins</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
            {locationStats.map((loc) => (
              <div
                key={loc.id}
                className="p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm space-y-4 flex flex-col justify-between hover:border-sky-500/40 transition-all min-w-0"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={`font-bold truncate ${
                        loc.type === 'Warehouse'
                          ? 'text-amber-600 dark:text-amber-400'
                          : loc.type === 'Retail Store'
                          ? 'text-sky-600 dark:text-sky-400'
                          : 'text-indigo-600 dark:text-indigo-400'
                      }`}
                    >
                      {loc.type}
                    </span>
                    {loc.isPosEnabled && (
                      <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0">
                        <Monitor className="w-3.5 h-3.5" />
                        <span>POS Active</span>
                      </span>
                    )}
                  </div>

                  <div className="min-w-0">
                    <h4 className="font-black text-base text-slate-900 dark:text-white truncate">
                      {loc.name}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{loc.address}</p>
                  </div>
                </div>

                <div className="space-y-2 text-xs pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-400 gap-2">
                    <span>Units On Hand:</span>
                    <strong className="text-slate-900 dark:text-white font-extrabold ui-number">{loc.totalStock.toLocaleString()} units</strong>
                  </div>
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-400 gap-2">
                    <span>Inventory Cost:</span>
                    <strong className="text-slate-900 dark:text-white font-extrabold ui-number">{formatCurrency(loc.valuationCost)}</strong>
                  </div>
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-400 gap-2">
                    <span>Channel Revenue:</span>
                    <strong className="text-emerald-600 dark:text-emerald-400 font-extrabold ui-number">{formatCurrency(loc.revenue)}</strong>
                  </div>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('stock')}
                    className="w-full min-h-[44px] py-2 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <span>View Location Bins</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 6. RECENT ORDERS TABLE & LIVE AUDIT STREAM SPLIT */}
      {(viewMode === 'summary' || viewMode === 'audit') && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-6">
          {/* Recent Integrated Orders Table */}
          <div className="xl:col-span-8 min-w-0 bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between overflow-hidden">
            <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-base text-slate-900 dark:text-white tracking-tight">
                  Recent Integrated Orders
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Unified live orders across POS and Storefront
                </p>
              </div>

              {/* Channel Filter */}
              <div className="p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 grid grid-cols-3 sm:inline-flex text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setOrderChannelFilter('all')}
                  className={`min-h-[40px] sm:min-h-[36px] px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ui-number ${
                    orderChannelFilter === 'all'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  All ({orders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setOrderChannelFilter('POS')}
                  className={`min-h-[40px] sm:min-h-[36px] px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    orderChannelFilter === 'POS'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  POS
                </button>
                <button
                  type="button"
                  onClick={() => setOrderChannelFilter('ECOMMERCE')}
                  className={`min-h-[40px] sm:min-h-[36px] px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    orderChannelFilter === 'ECOMMERCE'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Storefront
                </button>
              </div>
            </div>

            {/* Mobile & Small Tablet Card Grid (< md) */}
            <div className="md:hidden">
              {filteredOrders.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">No orders match this channel filter.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 sm:p-4">
                  {filteredOrders.slice(0, 6).map((o) => (
                    <div
                      key={o.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 space-y-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-white truncate">
                            {o.orderNumber}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span
                            className={`text-[11px] font-bold shrink-0 ${
                              o.source === 'POS'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-indigo-600 dark:text-indigo-400'
                            }`}
                          >
                            {o.source === 'POS' ? 'POS' : 'Online'}
                          </span>
                        </div>
                        <span className="font-mono font-black text-sm text-slate-900 dark:text-white ui-number shrink-0">
                          {formatCurrency(o.totalAmount)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0 truncate">
                          <span className="font-bold text-slate-800 dark:text-slate-200">{o.customerName || 'Walk-In Customer'}</span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 ml-1.5 ui-number">· {o.items.length} items</span>
                        </div>
                        <span
                          className={`text-[11px] font-bold shrink-0 ${
                            o.status === 'Completed' || o.status === 'Delivered'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : o.status === 'Picking' || o.status === 'Stock Reserved'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          {o.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Table Container for Tablet Landscape & Desktop (>= md) */}
            <div className="hidden md:block overflow-x-auto custom-scrollbar">
              <table className="w-full text-left text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase text-[10px] font-black tracking-wider border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 xl:px-5">Order #</th>
                    <th className="py-3 px-4 xl:px-5">Customer</th>
                    <th className="py-3 px-4 xl:px-5">Channel</th>
                    <th className="py-3 px-4 xl:px-5 text-right">Total</th>
                    <th className="py-3 px-4 xl:px-5 text-right">Fulfillment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                        No orders match this channel filter.
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.slice(0, 6).map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4 xl:px-5 font-mono text-xs font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {o.orderNumber}
                        </td>
                        <td className="py-3 px-4 xl:px-5">
                          <div className="font-bold text-slate-900 dark:text-white text-xs">{o.customerName || 'Walk-In Customer'}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 ui-number">{o.items.length} item(s)</div>
                        </td>
                        <td className="py-3 px-4 xl:px-5 whitespace-nowrap">
                          <span
                            className={`text-xs font-bold ${
                              o.source === 'POS'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-indigo-600 dark:text-indigo-400'
                            }`}
                          >
                            {o.source === 'POS' ? 'POS Store' : 'Online Store'}
                          </span>
                        </td>
                        <td className="py-3 px-4 xl:px-5 text-right font-mono font-bold text-slate-900 dark:text-white ui-number whitespace-nowrap">
                          {formatCurrency(o.totalAmount)}
                        </td>
                        <td className="py-3 px-4 xl:px-5 text-right whitespace-nowrap">
                          <span
                            className={`text-xs font-bold ${
                              o.status === 'Completed' || o.status === 'Delivered'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : o.status === 'Picking' || o.status === 'Stock Reserved'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-sky-600 dark:text-sky-400'
                            }`}
                          >
                            {o.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 ui-number">
                Showing top {Math.min(6, filteredOrders.length)} of {filteredOrders.length} orders
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className="min-h-[40px] text-sky-600 dark:text-sky-400 font-bold hover:underline flex items-center gap-1 cursor-pointer self-start sm:self-auto"
              >
                <span>View Full Order Pipeline ({orders.length})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Live Stock Events & Audit Activity Stream */}
          <div className="xl:col-span-4 min-w-0 bg-white dark:bg-slate-900 p-4 sm:p-6 xl:p-7 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-5">
            <div>
              <div className="flex items-center justify-between mb-4 gap-2">
                <h3 className="font-extrabold text-base text-slate-900 dark:text-white tracking-tight">
                  Live Stock Events Stream
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('movements')}
                  className="min-h-[36px] inline-flex items-center text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer shrink-0"
                >
                  Full Audit Trail
                </button>
              </div>

              {stockMovements.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No stock movements recorded yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2.5 max-h-[380px] overflow-y-auto custom-scrollbar pr-1">
                  {stockMovements.slice(0, streamLimit).map((mov) => (
                    <div key={mov.id} className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 space-y-1 text-xs min-w-0">
                      <div className="flex items-center justify-between font-bold gap-2">
                        <span className="text-slate-900 dark:text-white truncate flex-1 min-w-0">{mov.productName}</span>
                        <span
                          className={`font-mono font-bold text-xs ui-number shrink-0 ${
                            mov.quantityChange > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {mov.quantityChange > 0 ? `+${mov.quantityChange}` : mov.quantityChange} units
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 gap-2">
                        <span className="truncate">{mov.locationName}</span>
                        <span className="font-semibold text-slate-600 dark:text-slate-300 shrink-0">{mov.type}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Health Gauge Box */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex justify-between items-center text-xs font-bold gap-2">
                <span className="text-slate-700 dark:text-slate-300">Fulfillment Health</span>
                <span className="text-emerald-600 dark:text-emerald-400 ui-number">{fulfillmentRate}% Operational</span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-sky-500 to-emerald-500 h-full rounded-full transition-all"
                  style={{ width: `${fulfillmentRate}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Double-entry atomic stock deductions synchronized across all channels
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
