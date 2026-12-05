import React, { useState, useEffect } from 'react';
import { useCommerce } from '../../context/CommerceContext';
import { modalManager } from '../../services/modalManager';
import { AUTHORIZED_MANAGERS } from './PriceOverrideModal';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  X,
  Check,
  AlertCircle,
} from 'lucide-react';

interface CashMovementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const CashMovementModal: React.FC<CashMovementModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const {
    posShift,
    addPosCashMovement,
    formatCurrency,
    formatDisplayAmount,
    convertCurrency,
    currentCurrency,
  } = useCommerce();

  const [type, setType] = useState<'Cash In' | 'Cash Out'>('Cash Out');
  const [amountInput, setAmountInput] = useState<string>('');
  const [reasonInput, setReasonInput] = useState<string>('');
  const [requiresApproval, setRequiresApproval] = useState<boolean>(false);
  const [managerPin, setManagerPin] = useState<string>('1234');
  const [approvedManagerName, setApprovedManagerName] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const currencyRate = currentCurrency?.rate && currentCurrency.rate > 0 ? currentCurrency.rate : 1;
  const currencyDisplaySymbol = currentCurrency?.code === 'SLE' ? 'Le' : (currentCurrency?.symbol || '$');
  const isShiftOpen = posShift.status === 'Open' && Boolean(posShift.id);

  // Coordinate registration with modalManager for stacked modal handling & POS hotkey suppression
  useEffect(() => {
    if (isOpen) {
      setErrorMessage(null);
      modalManager.registerModal('pos-cash-movement-modal', {
        closeOnEscape: true,
        onEscape: onClose,
        titleId: 'pos-cash-movement-modal-title',
      });
    }
    return () => {
      if (isOpen) {
        modalManager.unregisterModal('pos-cash-movement-modal');
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const presetReasonsCashOut = [
    'Store Office Supplies / Petty Cash',
    'Local Courier / Delivery Fee',
    'Emergency Cleaning Services',
    'Customer Cash Change Refill',
    'Vendor Cash Payment on Delivery',
    'Mid-Day Safe Deposit Drop',
  ];

  const presetReasonsCashIn = [
    'Morning Cash Float Top-Up',
    'Safe Transfer to Register',
    'Petty Cash Expense Reimbursement Return',
    'Owner / Capital Cash Addition',
  ];

  const quickBaseAmounts = [10, 20, 50, 100];
  const currentPresets = type === 'Cash Out' ? presetReasonsCashOut : presetReasonsCashIn;

  const evaluateApproval = (targetType: 'Cash In' | 'Cash Out', val: string) => {
    const numericDisplayVal = parseFloat(val) || 0;
    const baseVal = numericDisplayVal / currencyRate;
    const needsPin =
      (targetType === 'Cash Out' && baseVal > 100) ||
      (targetType === 'Cash In' && baseVal > 500);
    setRequiresApproval(needsPin);
  };

  const handleTypeSwitch = (nextType: 'Cash In' | 'Cash Out') => {
    setType(nextType);
    setErrorMessage(null);
    evaluateApproval(nextType, amountInput);
  };

  const handlePresetSelect = (reason: string) => {
    setReasonInput(reason);
    setErrorMessage(null);
  };

  const handleAmountChange = (val: string) => {
    setAmountInput(val);
    setErrorMessage(null);
    evaluateApproval(type, val);
  };

  const numericPreviewDisplay = parseFloat(amountInput) || 0;
  const currentDrawerDisplay = Math.round(convertCurrency(posShift.closingCashCalculated || 0) * 100) / 100;
  const projectedDrawerDisplay =
    numericPreviewDisplay > 0
      ? currentDrawerDisplay + (type === 'Cash In' ? numericPreviewDisplay : -numericPreviewDisplay)
      : currentDrawerDisplay;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!isShiftOpen) {
      setErrorMessage('Open a POS register shift before recording Cash Paid-In or Paid-Out.');
      return;
    }

    const numericDisplayAmount = parseFloat(amountInput);
    const baseAmount = Math.round((numericDisplayAmount / currencyRate) * 100) / 100;
    if (!Number.isFinite(numericDisplayAmount) || numericDisplayAmount <= 0 || baseAmount <= 0) {
      setErrorMessage('Please enter a valid positive cash amount.');
      return;
    }

    if (!reasonInput.trim()) {
      setErrorMessage('Please state a reason for this cash movement.');
      return;
    }

    let managerName = approvedManagerName;
    if (requiresApproval && !approvedManagerName) {
      const mgr = AUTHORIZED_MANAGERS.find((m) => m.pin === managerPin);
      if (!mgr) {
        setErrorMessage(
          `Invalid Manager PIN. Authorization is required for ${
            type === 'Cash Out'
              ? `payouts over ${formatCurrency(100)}`
              : `float additions over ${formatCurrency(500)}`
          }.`
        );
        return;
      }
      managerName = `${mgr.name} (${mgr.role})`;
    }

    setIsSubmitting(true);
    try {
      await addPosCashMovement(type, baseAmount, reasonInput.trim(), managerName || undefined);
      setAmountInput('');
      setReasonInput('');
      setRequiresApproval(false);
      setApprovedManagerName('');
      setErrorMessage(null);
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to record cash movement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pos-cash-movement-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 rounded-none sm:rounded-3xl w-full sm:max-w-xl md:max-w-2xl shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[92dvh]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                type === 'Cash In'
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                  : 'bg-rose-500/20 text-rose-400 border-rose-500/30'
              }`}
            >
              {type === 'Cash In' ? (
                <ArrowDownLeft className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <ArrowUpRight className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h3
                id="pos-cash-movement-modal-title"
                className="font-bold text-sm sm:text-base tracking-tight text-white truncate"
              >
                Register Cash Paid-In / Paid-Out
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate ui-number">
                {posShift.id ? `Shift ${posShift.id}` : 'No Open Shift'} · {posShift.cashierName || 'Unassigned'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-xl bg-slate-800 sm:bg-transparent hover:bg-slate-800 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label="Close cash movement dialog"
          >
            <X className="w-5 h-5 sm:w-4 sm:h-4" />
          </button>
        </div>

        {/* Form Body + Sticky Thumb-Zone Footer */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-5">
            {!isShiftOpen && (
              <div
                role="alert"
                className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-2xl text-xs font-semibold flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>No open POS shift detected. Open a register shift first so Paid-In and Paid-Out movements reconcile to the active till.</span>
              </div>
            )}

            {/* Transaction Type Segmented Control */}
            <div>
              <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                Transaction Type
              </span>
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => handleTypeSwitch('Cash Out')}
                  aria-pressed={type === 'Cash Out'}
                  className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    type === 'Cash Out'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Cash Paid-Out (Payout)</span>
                  <span className="sm:hidden">Paid-Out</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTypeSwitch('Cash In')}
                  aria-pressed={type === 'Cash In'}
                  className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    type === 'Cash In'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <ArrowDownLeft className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Cash Paid-In (Float)</span>
                  <span className="sm:hidden">Paid-In</span>
                </button>
              </div>
            </div>

            {/* Responsive 2-column form body on tablet/desktop (md+) */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              {/* Left Column: Amount Input, Quick Chips & Drawer Balance */}
              <div className="md:col-span-5 space-y-3">
                <div>
                  <label
                    htmlFor="cash-movement-amount"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Cash Amount ({currencyDisplaySymbol})
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3.5 font-bold text-slate-400 text-sm">{currencyDisplaySymbol}</span>
                    <input
                      id="cash-movement-amount"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      required
                      disabled={!isShiftOpen || isSubmitting}
                      value={amountInput}
                      onChange={(e) => handleAmountChange(e.target.value)}
                      placeholder="0.00"
                      className="w-full min-h-[48px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-3.5 text-lg font-black text-slate-900 dark:text-white font-mono ui-number focus:outline-none focus:border-blue-500 disabled:opacity-50"
                    />
                  </div>
                </div>

                {/* Quick Amount Chips */}
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-2 gap-1.5">
                  {quickBaseAmounts.map((baseAmt) => {
                    const presetDisplay = Math.round(convertCurrency(baseAmt));
                    const active = Math.abs(numericPreviewDisplay - presetDisplay) < 0.01;
                    return (
                      <button
                        key={baseAmt}
                        type="button"
                        disabled={!isShiftOpen || isSubmitting}
                        onClick={() => handleAmountChange(presetDisplay.toFixed(2))}
                        className={`min-h-[44px] sm:min-h-[38px] px-2 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ui-number whitespace-nowrap disabled:opacity-50 ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {formatDisplayAmount(presetDisplay)}
                      </button>
                    );
                  })}
                </div>

                {/* Live Drawer Balance Summary */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs ui-number">
                  <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-400">
                    <span>Current Drawer</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-200">
                      {formatDisplayAmount(currentDrawerDisplay)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-700">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Projected Drawer</span>
                    <span
                      className={`font-bold ${
                        type === 'Cash In'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatDisplayAmount(projectedDrawerDisplay)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Column: Quick Presets & Description Input */}
              <div className="md:col-span-7 space-y-3.5">
                <div>
                  <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Quick Preset Reasons
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {currentPresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={!isShiftOpen || isSubmitting}
                        onClick={() => handlePresetSelect(preset)}
                        className={`min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold border text-left transition-colors cursor-pointer leading-snug disabled:opacity-50 ${
                          reasonInput === preset
                            ? 'bg-blue-500/15 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="cash-movement-reason"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Description / Expense Reference
                  </label>
                  <input
                    id="cash-movement-reason"
                    type="text"
                    required
                    disabled={!isShiftOpen || isSubmitting}
                    value={reasonInput}
                    onChange={(e) => {
                      setReasonInput(e.target.value);
                      setErrorMessage(null);
                    }}
                    placeholder="e.g. Receipt paper roll purchase or safe transfer..."
                    className="w-full min-h-[44px] sm:min-h-[42px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 px-3.5 text-sm sm:text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            {/* Manager Approval Section for Large Amounts */}
            {requiresApproval && (
              <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-2xl space-y-3">
                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-xs">
                  <Lock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    Manager approval required ({type} over {type === 'Cash Out' ? formatCurrency(100) : formatCurrency(500)})
                  </span>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Select Authorizing Store Manager
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {AUTHORIZED_MANAGERS.map((mgr) => (
                      <button
                        key={mgr.id}
                        type="button"
                        onClick={() => {
                          setApprovedManagerName(`${mgr.name} (${mgr.role})`);
                          setManagerPin(mgr.pin);
                          setErrorMessage(null);
                        }}
                        className={`min-h-[48px] p-2.5 rounded-xl text-left border text-xs transition-all cursor-pointer ${
                          approvedManagerName.startsWith(mgr.name)
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                        }`}
                      >
                        <span className="block truncate font-bold text-slate-900 dark:text-white">{mgr.name}</span>
                        <span className="text-[11px] text-slate-500 ui-number">
                          {mgr.role} · PIN {mgr.pin}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 rounded-xl text-xs flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          {/* Sticky Thumb-Zone Footer */}
          <div className="px-4 sm:px-6 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] sm:min-h-[42px] px-4 sm:px-5 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isShiftOpen || isSubmitting}
              className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-[42px] px-5 sm:px-6 py-2 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                type === 'Cash In'
                  ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/20'
                  : 'bg-rose-600 hover:bg-rose-500 shadow-rose-600/20'
              }`}
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? 'Saving…' : `Record ${type}`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
