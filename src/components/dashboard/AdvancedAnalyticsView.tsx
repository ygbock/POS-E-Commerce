import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Boxes, DollarSign, RefreshCw, TrendingUp, Download } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { reportingApi, InventoryValuation, SalesSummary } from '../../services/reportingApi';

type ChannelFilter = 'all' | 'POS' | 'ECOMMERCE' | 'PHONE' | 'WHOLESALE';

function isoDate(daysAgo = 30) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

const money = (value: string | number) => Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const AdvancedAnalyticsView: React.FC = () => {
  const [from, setFrom] = useState(isoDate(30));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [channel, setChannel] = useState<ChannelFilter>('all');
  const [sales, setSales] = useState<SalesSummary | null>(null);
  const [inventory, setInventory] = useState<InventoryValuation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [salesData, inventoryData] = await Promise.all([
        reportingApi.getSalesSummary({ from, to, channel: channel === 'all' ? undefined : channel }),
        reportingApi.getInventoryValuation(),
      ]);
      setSales(salesData);
      setInventory(inventoryData);
    } catch (err: any) {
      setError(err?.message || 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [from, to, channel]);

  const handleExport = () => {
    if (!sales) return;
    const rows = [
      ['Day', 'Orders', 'Revenue', 'Gross Profit'],
      ...sales.daily.map(row => [row.day, row.orderCount, row.revenue, row.grossProfit]),
    ];
    const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `AbaCha_Analytics_${from}_${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const channelData = useMemo(() => sales?.byChannel.map(row => ({
    channel: row.channel,
    revenue: Number(row.revenue),
    grossProfit: Number(row.grossProfit),
  })) || [], [sales]);

  return (
    <div className="space-y-5 sm:space-y-6 pb-8 min-w-0">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white">Reports &amp; Analytics</h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">Server-aggregated financial and inventory metrics for the authenticated tenant.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-end gap-2.5 w-full xl:w-auto">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 min-w-0">
              From
              <input
                type="date"
                value={from}
                onChange={e => setFrom(e.target.value)}
                className="block w-full min-h-[44px] sm:min-h-[40px] mt-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800 ui-number"
              />
            </label>
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 min-w-0">
              To
              <input
                type="date"
                value={to}
                onChange={e => setTo(e.target.value)}
                className="block w-full min-h-[44px] sm:min-h-[40px] mt-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800 ui-number"
              />
            </label>
            <select
              aria-label="Filter analytics by channel"
              value={channel}
              onChange={e => setChannel(e.target.value as ChannelFilter)}
              className="w-full lg:w-auto min-h-[44px] sm:min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800"
            >
              <option value="all">All channels</option>
              <option value="POS">POS</option>
              <option value="ECOMMERCE">E-commerce</option>
              <option value="PHONE">Phone</option>
              <option value="WHOLESALE">Wholesale</option>
            </select>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading}
                className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                aria-label="Refresh reports"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleExport}
                disabled={!sales}
                className="flex-1 lg:flex-initial min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" /> Export
              </button>
            </div>
          </div>
        </div>
      </div>

      {error && <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-700 flex items-center gap-2 text-xs sm:text-sm"><AlertTriangle className="w-4 h-4 shrink-0" />{error}</div>}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4">
        <Metric icon={<DollarSign className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />} label="Revenue" value={sales ? money(sales.grossSales) : '—'} />
        <Metric icon={<TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />} label="Gross Profit" value={sales ? money(sales.grossProfit) : '—'} />
        <Metric icon={<TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />} label="Gross Margin" value={sales ? `${sales.grossMarginPercent.toFixed(2)}%` : '—'} />
        <Metric icon={<Boxes className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />} label="Inventory Cost" value={inventory ? money(inventory.costValue) : '—'} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 sm:gap-6">
        <div className="xl:col-span-2 min-w-0 bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800">
          <h3 className="font-black text-slate-900 dark:text-white mb-4 text-sm sm:text-base">Revenue &amp; Gross Profit</h3>
          <div className="h-56 sm:h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sales?.daily || []} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                <XAxis dataKey="day" tickFormatter={v => String(v).slice(5)} stroke="#94a3b8" fontSize={11} tickLine={false} />
                <YAxis
                  width={52}
                  stroke="#94a3b8"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={(v) => {
                    const num = Number(v) || 0;
                    return Math.abs(num) >= 1000 ? `${(num / 1000).toFixed(1)}k` : String(num);
                  }}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', color: '#ffffff', fontSize: '12px' }}
                  formatter={(v: any) => money(v)}
                />
                <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#0284c7" fill="#0284c7" fillOpacity={0.18} strokeWidth={2.5} />
                <Area type="monotone" dataKey="grossProfit" name="Gross Profit" stroke="#10b981" fill="#10b981" fillOpacity={0.12} strokeWidth={2.5} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="min-w-0 bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800">
          <h3 className="font-black text-slate-900 dark:text-white mb-4 text-sm sm:text-base">Sales by Channel</h3>
          <div className="h-56 sm:h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={channelData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                <XAxis dataKey="channel" stroke="#94a3b8" fontSize={11} tickLine={false} />
                <YAxis
                  width={52}
                  stroke="#94a3b8"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={(v) => {
                    const num = Number(v) || 0;
                    return Math.abs(num) >= 1000 ? `${(num / 1000).toFixed(1)}k` : String(num);
                  }}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', color: '#ffffff', fontSize: '12px' }}
                  formatter={(v: any) => money(v)}
                />
                <Bar dataKey="revenue" name="Revenue" fill="#0284c7" radius={[6, 6, 0, 0]} />
                <Bar dataKey="grossProfit" name="Gross Profit" fill="#10b981" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <section className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 min-w-0">
          <h3 className="font-black text-slate-900 dark:text-white mb-4 text-sm sm:text-base">Inventory Valuation</h3>
          {inventory && <div className="grid grid-cols-2 gap-2.5 sm:gap-4 text-sm">
            <Stat label="Variants" value={String(inventory.variantCount)} />
            <Stat label="On-hand units" value={inventory.onHandUnits} />
            <Stat label="Available units" value={inventory.availableUnits} />
            <Stat label="Reserved units" value={inventory.reservedUnits} />
            <Stat label="Cost value" value={money(inventory.costValue)} />
            <Stat label="Retail value" value={money(inventory.retailValue)} />
          </div>}
        </section>
        <section className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 min-w-0">
          <h3 className="font-black text-slate-900 dark:text-white mb-4 text-sm sm:text-base">Report Totals</h3>
          {sales && <div className="grid grid-cols-2 gap-2.5 sm:gap-4 text-sm">
            <Stat label="Orders" value={String(sales.orderCount)} />
            <Stat label="Average order" value={money(sales.averageOrderValue)} />
            <Stat label="Discounts" value={money(sales.discounts)} />
            <Stat label="Tax" value={money(sales.tax)} />
            <Stat label="Shipping" value={money(sales.shipping)} />
            <Stat label="COGS" value={money(sales.cogs)} />
          </div>}
        </section>
      </div>
    </div>
  );
};

const Metric: React.FC<{ icon: React.ReactNode; label: string; value: string }> = ({ icon, label, value }) => (
  <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-800 min-w-0">
    <div className="flex items-center gap-1.5 sm:gap-2 text-slate-500 text-[11px] sm:text-xs font-bold">{icon}<span className="truncate">{label}</span></div>
    <div className="mt-1.5 sm:mt-2 text-base sm:text-2xl font-black text-slate-900 dark:text-white ui-number truncate">{value}</div>
  </div>
);

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-2.5 sm:p-3 min-w-0">
    <div className="text-[11px] sm:text-xs text-slate-500 truncate">{label}</div>
    <div className="font-bold text-sm sm:text-base text-slate-900 dark:text-white mt-1 ui-number truncate">{value}</div>
  </div>
);
