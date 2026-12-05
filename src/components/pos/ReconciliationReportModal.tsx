import React, { useRef, useEffect } from 'react';
import { PosShift } from '../../types';
import { useCommerce } from '../../context/CommerceContext';
import { modalManager } from '../../services/modalManager';
import { getBillDefinitionsForCurrency } from '../../utils/cashDenominations';
import {
  FileText,
  Printer,
  Download,
  X,
  Landmark,
  DollarSign,
  TrendingUp,
  Receipt,
  Scale,
  Banknote,
} from 'lucide-react';

interface ReconciliationReportModalProps {
  shift: PosShift | null;
  isOpen: boolean;
  onClose: () => void;
}

export const ReconciliationReportModal: React.FC<ReconciliationReportModalProps> = ({
  shift,
  isOpen,
  onClose,
}) => {
  const { formatCurrency, formatDisplayAmount, convertCurrency, currentCurrency, currentLocation } = useCommerce();
  const reportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen && shift) {
      modalManager.registerModal('pos-reconciliation-report-modal', {
        closeOnEscape: true,
        onEscape: onClose,
        titleId: 'pos-reconciliation-report-title',
      });
    }
    return () => {
      if (isOpen && shift) {
        modalManager.unregisterModal('pos-reconciliation-report-modal');
      }
    };
  }, [isOpen, shift, onClose]);

  if (!isOpen || !shift) return null;

  const currencyDisplaySymbol = currentCurrency?.code === 'SLE' ? 'Le' : (currentCurrency?.symbol || '$');
  const currencyCodeLabel = currentCurrency?.code || 'USD';
  const recon = shift.reconciliation;
  const isClosed = shift.status === 'Closed';
  const openedDate = new Date(shift.openedAt);
  const closedDate = isClosed && shift.closedAt ? new Date(shift.closedAt) : new Date();

  // Duration calculation
  const durationMs = Math.max(0, closedDate.getTime() - openedDate.getTime());
  const durationHours = Math.floor(durationMs / (1000 * 60 * 60));
  const durationMins = Math.floor((durationMs % (1000 * 60 * 60)) / (1000 * 60));

  // Reconciliation arithmetic
  const openingFloat = shift.openingCash;
  const cashSales = shift.totalCashSales;
  const cashRefunds = shift.totalRefunds;
  const cashInTotal = shift.cashInTotal || 0;
  const cashOutTotal = shift.cashOutTotal || 0;
  const expectedCash = shift.closingCashCalculated;
  const primaryActualCash = isClosed ? (shift.closingCashActual ?? expectedCash) : expectedCash;
  const secondCountCash = isClosed ? (recon?.secondCount ?? primaryActualCash) : expectedCash;
  const rawVariance = isClosed ? primaryActualCash - expectedCash : 0;
  const isBalanced = !isClosed || Math.abs(rawVariance) < 0.01;
  const variance = isBalanced ? 0 : rawVariance;

  const netSales = shift.totalSales - shift.totalRefunds;
  const verifierDisplay = recon?.verifierName || shift.closingActor || shift.cashierName || 'Cashier';
  const closerDisplay =
    shift.closingActor ||
    recon?.supervisorName ||
    (isClosed ? 'Authorized Closer' : 'Pending Close');

  const handlePrint = () => {
    window.print();
  };

  const escapeCsvCell = (value: unknown): string => {
    const raw = String(value ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    if (/[",\r\n]/.test(neutralized)) {
      return `"${neutralized.replace(/"/g, '""')}"`;
    }
    return neutralized;
  };

  const formatCsvAmount = (baseAmount: number): string => convertCurrency(baseAmount).toFixed(2);

  const handleExportCsv = () => {
    const movementRows = (shift.cashMovements || []).map((m) => [
      new Date(m.performedAt).toLocaleString(),
      m.type,
      m.reason,
      m.cashierName || 'Cashier',
      `${m.type === 'Cash In' ? '+' : '-'}${formatCsvAmount(m.amount)}`,
    ]);

    const csvRows: (string | number)[][] = [
      ['POS END OF SHIFT RECONCILIATION REPORT'],
      ['Currency', currencyCodeLabel],
      ['Store Location', currentLocation.name],
      ['Terminal ID', shift.terminalId],
      ['Shift ID', shift.id],
      ['Cashier Name', shift.cashierName],
      ['Opened At', openedDate.toLocaleString()],
      ['Closed At', isClosed ? closedDate.toLocaleString() : 'In Progress'],
      ['Status', shift.status],
      [''],
      ['FINANCIAL SALES SUMMARY'],
      ['Total Gross Sales', formatCsvAmount(shift.totalSales)],
      ['Total Refunds', formatCsvAmount(shift.totalRefunds)],
      ['Net Sales', formatCsvAmount(netSales)],
      ['Transactions Count', shift.transactionsCount],
      [''],
      ['TENDER BREAKDOWN'],
      ['Cash Sales', formatCsvAmount(shift.totalCashSales)],
      ['Credit/Debit Cards', formatCsvAmount(shift.totalCardSales)],
      ['Mobile Money', formatCsvAmount(shift.totalMobileSales)],
      ['Fintech Wallet', formatCsvAmount(shift.totalWalletSales)],
      [''],
      ['REGISTER CASH DRAWER BALANCING'],
      ['Opening Cash Float', formatCsvAmount(openingFloat)],
      ['+ Cash Sales Collections', formatCsvAmount(cashSales)],
      ['- Cash Refunds Processed', formatCsvAmount(cashRefunds)],
      ['+ Paid-In Cash Additions', formatCsvAmount(cashInTotal)],
      ['- Paid-Out Cash Expenses', formatCsvAmount(cashOutTotal)],
      ['= Expected Cash in Drawer', formatCsvAmount(expectedCash)],
      ['Physical Primary Count', isClosed ? formatCsvAmount(primaryActualCash) : 'Pending Close'],
      ['Physical Second Verification Count', isClosed ? formatCsvAmount(secondCountCash) : 'Pending Close'],
      ['Cash Variance (Overage/Shortage)', isClosed ? formatCsvAmount(variance) : '0.00'],
      ['Variance Reason Classification', recon?.varianceReason || (isClosed ? 'Balanced' : 'Pending Close')],
      ['Reconciliation Notes', recon?.notes || shift.notes || ''],
      [''],
      ['RECONCILIATION SIGN-OFF'],
      ['Double Check Verifier', isClosed ? verifierDisplay : 'Pending Close'],
      ['Closing Actor / Sign-off', closerDisplay],
      ['General Ledger Reference', recon?.ledgerEntryId || `ledg-shf-${shift.id}`],
    ];

    if (movementRows.length > 0) {
      csvRows.push([''], ['CASH MOVEMENTS (PAID-IN / PAID-OUT)'], ['Time', 'Type', 'Reason', 'Performed By', 'Amount'], ...movementRows);
    }

    const csvText = csvRows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Reconciliation_Report_${shift.id}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pos-reconciliation-report-title"
    >
      <div className="bg-white dark:bg-slate-900 border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 rounded-none sm:rounded-3xl w-full sm:max-w-2xl shadow-2xl overflow-hidden h-[100dvh] sm:h-auto sm:max-h-[94dvh] flex flex-col">
        {/* Header Bar */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0 border-b border-slate-800">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/30 flex items-center justify-center shadow-md shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="pos-reconciliation-report-title" className="font-extrabold text-sm sm:text-base tracking-tight text-white flex flex-wrap items-center gap-2">
                <span className="truncate">Shift Reconciliation Report</span>
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-slate-800 border border-slate-700 text-slate-300 truncate max-w-[140px]">
                  {shift.id}
                </span>
              </h3>
              <p className="text-[11px] text-slate-400 font-medium truncate">
                {currentLocation.name} • {shift.terminalId} • Cashier: {shift.cashierName}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold"
              title="Export CSV Data"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">CSV</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold shadow-md shadow-sky-600/20"
              title="Print Official Document"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Print Report</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer flex items-center justify-center shrink-0"
              aria-label="Close reconciliation report"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Printable Document Body */}
        <div ref={reportRef} className="flex-1 min-h-0 p-4 sm:p-6 overflow-y-auto space-y-6 text-slate-900 dark:text-slate-100 text-xs">
          {/* Printable Header */}
          <div className="text-center pb-4 border-b border-slate-200 dark:border-slate-800 space-y-1">
            <h2 className="text-lg font-black uppercase tracking-wider text-slate-900 dark:text-white">
              {currentLocation.name}
            </h2>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">
              REGISTER TILL AUDIT & SHIFT RECONCILIATION STATEMENT
            </p>
            <p className="text-[11px] font-mono text-slate-400 break-all">
              Terminal: {shift.terminalId} • Shift ID: {shift.id} • Cashier: {shift.cashierName}
            </p>
          </div>

          {/* Metadata Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700/80">
            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Opened At</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200 ui-number">
                {openedDate.toLocaleDateString()} {openedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Closed At</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200 ui-number">
                {isClosed
                  ? `${closedDate.toLocaleDateString()} ${closedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'In Progress'}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Shift Duration</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200 ui-number">
                {durationHours}h {durationMins}m
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Terminal Status</span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200">
                {shift.status}
              </span>
            </div>
          </div>

          {/* 1. FINANCIAL SALES & TENDER SUMMARY */}
          <div className="space-y-3">
            <h4 className="text-xs font-black uppercase text-slate-800 dark:text-white tracking-wider flex items-center gap-2 border-b pb-1.5 border-slate-200 dark:border-slate-800">
              <TrendingUp className="w-4 h-4 text-sky-500" />
              <span>1. Shift Revenue & Tender Breakdown</span>
            </h4>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Gross Sales</span>
                <span className="text-sm font-black font-mono text-slate-900 dark:text-white">
                  {formatCurrency(shift.totalSales)}
                </span>
              </div>
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Refunds</span>
                <span className="text-sm font-black font-mono text-rose-600 dark:text-rose-400">
                  -{formatCurrency(shift.totalRefunds)}
                </span>
              </div>
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Net Revenue</span>
                <span className="text-sm font-black font-mono text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(netSales)}
                </span>
              </div>
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Bills Issued</span>
                <span className="text-sm font-black text-slate-900 dark:text-white">
                  {shift.transactionsCount} receipts
                </span>
              </div>
            </div>

            {/* Tender Table */}
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-2xl">
              <table className="w-full min-w-[360px] text-left text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800/80 font-bold text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="p-2.5">Payment Method</th>
                    <th className="p-2.5 text-right">Collection Amount</th>
                    <th className="p-2.5 text-right">% Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  <tr>
                    <td className="p-2.5 font-bold flex items-center gap-2">
                      <Banknote className="w-4 h-4 text-emerald-500" />
                      <span>Cash Tender Collections</span>
                    </td>
                    <td className="p-2.5 text-right font-mono font-bold text-slate-900 dark:text-white">
                      {formatCurrency(shift.totalCashSales)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-500">
                      {shift.totalSales > 0 ? ((shift.totalCashSales / shift.totalSales) * 100).toFixed(1) : 0}%
                    </td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-bold flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-sky-500" />
                      <span>Credit / Debit Cards</span>
                    </td>
                    <td className="p-2.5 text-right font-mono font-bold text-slate-900 dark:text-white">
                      {formatCurrency(shift.totalCardSales)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-500">
                      {shift.totalSales > 0 ? ((shift.totalCardSales / shift.totalSales) * 100).toFixed(1) : 0}%
                    </td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-bold flex items-center gap-2">
                      <DollarSign className="w-4 h-4 text-amber-500" />
                      <span>Mobile Money / Fintech Wallet</span>
                    </td>
                    <td className="p-2.5 text-right font-mono font-bold text-slate-900 dark:text-white">
                      {formatCurrency(shift.totalMobileSales + shift.totalWalletSales)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-500">
                      {shift.totalSales > 0 ? (((shift.totalMobileSales + shift.totalWalletSales) / shift.totalSales) * 100).toFixed(1) : 0}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. REGISTER CASH DRAWER BALANCING & VARIANCE AUDIT */}
          <div className="space-y-3">
            <h4 className="text-xs font-black uppercase text-slate-800 dark:text-white tracking-wider flex items-center gap-2 border-b pb-1.5 border-slate-200 dark:border-slate-800">
              <Scale className="w-4 h-4 text-amber-500" />
              <span>2. Register Till Cash Balancing Statement</span>
            </h4>

            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2 font-mono text-xs">
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-600 dark:text-slate-400 font-sans">Starting Opening Cash Float:</span>
                <span className="font-bold text-slate-900 dark:text-white">{formatCurrency(openingFloat)}</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-600 dark:text-slate-400 font-sans">+ Cash Sales Collections:</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">+{formatCurrency(cashSales)}</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-600 dark:text-slate-400 font-sans">- Cash Refunds Processed:</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">-{formatCurrency(cashRefunds)}</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-600 dark:text-slate-400 font-sans">+ Paid-In Cash Additions (Cash In):</span>
                <span className="font-bold text-sky-600 dark:text-sky-400">+{formatCurrency(cashInTotal)}</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-600 dark:text-slate-400 font-sans">- Paid-Out Cash Expenses (Cash Out):</span>
                <span className="font-bold text-amber-600 dark:text-amber-400">-{formatCurrency(cashOutTotal)}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-t border-b border-slate-300 dark:border-slate-600 font-black text-sm">
                <span className="font-sans">Calculated Expected Cash in Drawer:</span>
                <span className="text-sky-600 dark:text-sky-400">{formatCurrency(expectedCash)}</span>
              </div>
            </div>

            {/* Actual Physical Counts vs Variance */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Primary Physical Count</span>
                <span className="text-sm font-black font-mono text-slate-900 dark:text-white ui-number">
                  {isClosed ? formatCurrency(primaryActualCash) : 'Pending Close'}
                </span>
              </div>
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Secondary Double Check</span>
                <span className="text-sm font-black font-mono text-slate-900 dark:text-white ui-number">
                  {isClosed ? formatCurrency(secondCountCash) : 'Pending Close'}
                </span>
              </div>
              <div className={`p-3 rounded-xl border ${
                !isClosed
                  ? 'bg-slate-100 border-slate-200 dark:bg-slate-800 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  : isBalanced
                  ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:border-rose-800 text-rose-800 dark:text-rose-300'
              }`}>
                <span className="text-[10px] font-bold uppercase block opacity-80">Reconciliation Variance</span>
                <span className="text-sm font-black font-mono ui-number">
                  {isClosed ? (
                    <>
                      {variance > 0 ? '+' : ''}{formatCurrency(variance)}
                      <span className="text-[10px] font-sans font-bold ml-1">
                        ({isBalanced ? 'Balanced' : variance > 0 ? 'Overage' : 'Shortage'})
                      </span>
                    </>
                  ) : (
                    'Pending Close'
                  )}
                </span>
              </div>
            </div>

            {/* Denomination Matrix if captured */}
            {recon?.denominations && (() => {
              const baseBills = getBillDefinitionsForCurrency(currencyCodeLabel);
              const hasLegacyHighBills =
                currencyCodeLabel === 'SLE' &&
                ((recon.denominations.hundreds || 0) > 0 || (recon.denominations.fifties || 0) > 0);
              const reportBills = hasLegacyHighBills ? getBillDefinitionsForCurrency('USD') : baseBills;
              return (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="font-bold text-[11px] text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                    Physical Cash Denomination Count Matrix
                  </p>
                  <div className={`grid grid-cols-2 sm:grid-cols-3 gap-2 text-center font-mono text-[11px] ${reportBills.length === 5 ? 'md:grid-cols-6' : 'md:grid-cols-7'}`}>
                    {reportBills.map((bill) => (
                      <div key={bill.key} className="p-1.5 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-700">
                        <span className="text-[9px] text-slate-400 block">{currencyDisplaySymbol}{bill.value}s</span>
                        <strong className="text-slate-800 dark:text-slate-200 ui-number">
                          {recon.denominations?.[bill.key] ?? 0}
                        </strong>
                      </div>
                    ))}
                    <div className="p-1.5 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-700">
                      <span className="text-[9px] text-slate-400 block">Coins</span>
                      <strong className="text-slate-800 dark:text-slate-200 ui-number">{formatDisplayAmount(recon.denominations.coins || 0)}</strong>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* 3. CASH MOVEMENTS LOG (PAID-IN / PAID-OUT) */}
          {shift.cashMovements && shift.cashMovements.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-xs font-black uppercase text-slate-800 dark:text-white tracking-wider flex items-center gap-2 border-b pb-1.5 border-slate-200 dark:border-slate-800">
                <Banknote className="w-4 h-4 text-emerald-500" />
                <span>3. Shift Cash Paid-In & Paid-Out Log</span>
              </h4>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-2xl">
                <table className="w-full min-w-[460px] text-left text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800/80 font-bold text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="p-2.5">Time</th>
                      <th className="p-2.5">Type</th>
                      <th className="p-2.5">Reason</th>
                      <th className="p-2.5">Performed By</th>
                      <th className="p-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {shift.cashMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="p-2.5 font-mono text-slate-500 ui-number">
                          {new Date(m.performedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="p-2.5">
                          <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                            m.type === 'Cash In' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}>
                            {m.type}
                          </span>
                        </td>
                        <td className="p-2.5 font-medium text-slate-800 dark:text-slate-200">{m.reason}</td>
                        <td className="p-2.5 text-slate-500">{m.cashierName || m.approvedBy || 'Cashier'}</td>
                        <td className="p-2.5 text-right font-mono font-bold ui-number">
                          {m.type === 'Cash In' ? '+' : '-'}{formatCurrency(m.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. GENERAL LEDGER POSTING & SIGN-OFF */}
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <h4 className="text-xs font-black uppercase text-slate-800 dark:text-white tracking-wider flex items-center gap-2">
              <Landmark className="w-4 h-4 text-sky-500" />
              <span>4. Reconciliation Audit & Sign-Off</span>
            </h4>

            <div className="bg-slate-900 text-white p-4 rounded-2xl space-y-2 border border-slate-800 text-xs">
              <div className="flex flex-wrap justify-between items-center gap-2 text-[11px] font-mono border-b border-slate-800 pb-2">
                <span className="truncate">AUDIT REF: {recon?.ledgerEntryId || `ledg-shf-${shift.id}`}</span>
                <span className={`font-bold ${isClosed ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {isClosed ? 'POSTED & VERIFIED' : 'OPEN SHIFT — PROVISIONAL PREVIEW'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1">
                <div>
                  <span className="text-slate-400 block">Double Check Verifier:</span>
                  <strong className="text-slate-200">{isClosed ? verifierDisplay : 'Pending Close'}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Authorized Closer / Approval:</span>
                  <strong className={isClosed ? 'text-emerald-400' : 'text-amber-300'}>{closerDisplay}</strong>
                </div>
              </div>
              {(recon?.notes || shift.notes) && (
                <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-300">
                  <span className="text-slate-400 block">Audit Notes:</span>
                  <p className="mt-0.5">{recon?.notes || shift.notes}</p>
                </div>
              )}
            </div>

            {/* Signature Block */}
            <div className="grid grid-cols-2 gap-6 pt-6 text-center">
              <div className="space-y-8">
                <div className="border-b-2 border-slate-300 dark:border-slate-700 pb-1">
                  <span className="font-script text-lg text-slate-700 dark:text-slate-300">{shift.cashierName}</span>
                </div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Cashier Signature & Acceptance
                </span>
              </div>
              <div className="space-y-8">
                <div className="border-b-2 border-slate-300 dark:border-slate-700 pb-1">
                  <span className="font-script text-lg text-slate-700 dark:text-slate-300">{closerDisplay}</span>
                </div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Authorized Closer / Manager Sign-Off
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
