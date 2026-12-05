import React, { useState, useEffect } from 'react';
import { useCommerce } from '../../context/CommerceContext';
import { authClient } from '../../services/authClient';
import { modalManager } from '../../services/modalManager';
import { PosShiftReconciliation, CashDenominations, PosShift } from '../../types';
import {
  getBillDefinitionsForCurrency,
  createEmptyDenominations,
  computeDenominationSum,
} from '../../utils/cashDenominations';
import { CashMovementModal } from './CashMovementModal';
import { ReconciliationReportModal } from './ReconciliationReportModal';
import {
  Lock,
  Unlock,
  Calculator,
  X,
  CheckCircle,
  AlertTriangle,
  Scale,
  ShieldCheck,
  Layers,
  History,
  Banknote,
  UserCheck,
  ChevronRight,
  ArrowLeft,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  Printer,
} from 'lucide-react';

interface ShiftModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ShiftModal: React.FC<ShiftModalProps> = ({ isOpen, onClose }) => {
  const {
    formatCurrency,
    formatDisplayAmount,
    convertCurrency,
    currentCurrency,
    currentLocation,
    setCurrentLocationId,
    syncPosShift,
    refreshPosState,
  } = useCommerce();
  const authUser = authClient.getUser();

  const currencyRate = currentCurrency?.rate && currentCurrency.rate > 0 ? currentCurrency.rate : 1;
  const currencyDisplaySymbol = currentCurrency?.code === 'SLE' ? 'Le' : (currentCurrency?.symbol || '$');
  const toBaseCurrency = (displayVal: number): number => Math.round((displayVal / currencyRate) * 100) / 100;

  type ServerShift = any;
  type DbLocation = { id: string; code: string; name: string; type: string; is_pos_enabled?: boolean };
  const [posShift, setPosShift] = useState<ServerShift>({
    id: '', status: 'Closed', cashierName: '', openingCash: 0, closingCashCalculated: 0,
    closingCashActual: 0, cashDifference: 0, openedAt: new Date().toISOString(),
    closedAt: null, transactionsCount: 0, totalSales: 0, totalCashSales: 0, totalCardSales: 0,
    totalMobileSales: 0, totalWalletSales: 0, totalRefunds: 0,
  });
  const [posShiftHistory, setPosShiftHistory] = useState<ServerShift[]>([]);
  const [dbLocations, setDbLocations] = useState<DbLocation[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string>(currentLocation?.id || '');
  const [newLocationName, setNewLocationName] = useState<string>('Main Retail Store');
  const [newLocationCode, setNewLocationCode] = useState<string>('STR-01');
  const [serverLoading, setServerLoading] = useState(false);
  const [serverError, setServerError] = useState('');

  const [openingCashInput, setOpeningCashInput] = useState<string>(() => convertCurrency(100).toFixed(2));
  const [cashierNameInput, setCashierNameInput] = useState<string>(
    posShift.cashierName || authUser?.name || authUser?.email || 'Cashier'
  );

  // Modal sub-states
  const [showCashMovementModal, setShowCashMovementModal] = useState<boolean>(false);
  const [selectedReportShift, setSelectedReportShift] = useState<PosShift | null>(null);

  // Multi-step Reconciliation State
  const [reconStep, setReconStep] = useState<1 | 2 | 3 | 4>(1);
  const [activeTab, setActiveTab] = useState<'status' | 'close' | 'history' | 'open'>('status');

  // Step 1: Denominations & Primary Count (counted in active display currency)
  const billDefinitions = getBillDefinitionsForCurrency(currentCurrency?.code);
  const [denominations, setDenominations] = useState<CashDenominations>(() => createEmptyDenominations());

  const denominationSumDisplay = computeDenominationSum(denominations);

  const [primaryCountInput, setPrimaryCountInput] = useState<string>('');
  const activePrimaryDisplay = primaryCountInput !== '' ? parseFloat(primaryCountInput) || 0 : denominationSumDisplay;
  const activePrimaryBase = toBaseCurrency(activePrimaryDisplay);

  // Step 2: Second Count / Double Check (entered in active display currency)
  const [secondCountInput, setSecondCountInput] = useState<string>('');
  const [doubleCheckError, setDoubleCheckError] = useState<string>('');

  // Step 3: Variance Reason & Notes
  const [varianceReason, setVarianceReason] = useState<PosShiftReconciliation['varianceReason']>('Balanced');
  const [closeNotes, setCloseNotes] = useState<string>('');

  // Selected History Shift Modal view
  const [viewHistoryShift, setViewHistoryShift] = useState<PosShift | null>(null);

  const resetReconciliationForm = () => {
    setReconStep(1);
    setDenominations(createEmptyDenominations());
    setPrimaryCountInput('');
    setSecondCountInput('');
    setDoubleCheckError('');
    setVarianceReason('Balanced');
    setCloseNotes('');
  };

  // Coordinate registration with modalManager for stacked modal handling & POS hotkey suppression
  useEffect(() => {
    if (isOpen) {
      modalManager.registerModal('pos-shift-modal', {
        closeOnEscape: true,
        onEscape: onClose,
        titleId: 'pos-shift-modal-title',
      });
    }
    return () => {
      if (isOpen) {
        modalManager.unregisterModal('pos-shift-modal');
      }
    };
  }, [isOpen, onClose]);

  const mapServerShift = (s: any): PosShift => ({
    id: s.id || '',
    terminalId: s.terminal_id || 'Terminal 01',
    status: s.status === 'OPEN' ? 'Open' : 'Closed',
    cashierName: s.cashier_name || 'Cashier',
    closingActor: s.closing_actor || undefined,
    openingCash: Number(s.opening_cash || 0),
    closingCashCalculated: Number(s.expected_cash || 0),
    closingCashActual: s.counted_cash == null ? 0 : Number(s.counted_cash),
    cashDifference: s.variance == null ? 0 : Number(s.variance),
    openedAt: s.opened_at || new Date().toISOString(),
    closedAt: s.closed_at || undefined,
    transactionsCount: Number(s.summary?.transactions_count || 0),
    totalSales: Number(s.summary?.total_sales || 0),
    totalCashSales: Number(s.summary?.total_cash_sales || 0),
    totalCardSales: Number(s.summary?.total_card_sales || 0),
    totalMobileSales: Number(s.summary?.total_mobile_sales || 0),
    totalWalletSales: Number(s.summary?.total_wallet_sales || 0),
    totalRefunds: Number(s.summary?.total_refunds || 0),
    cashInTotal: Number(s.summary?.cash_in_total || 0),
    cashOutTotal: Number(s.summary?.cash_out_total || 0),
    cashMovements: Array.isArray(s.movements)
      ? s.movements.map((m: any) => ({
          id: m.id,
          type: m.type,
          amount: Number(m.amount || 0),
          reason: m.reason || '',
          cashierName: m.performed_by || s.cashier_name || 'Cashier',
          performedAt: m.created_at || m.performed_at || new Date().toISOString(),
        }))
      : undefined,
    notes: s.reconciliation?.notes || undefined,
    reconciliation: s.reconciliation || undefined,
  });

  const buildEmptyClosedShift = () => ({
    id: '',
    terminalId: 'Terminal 01',
    status: 'Closed',
    cashierName: authUser?.name || authUser?.email || '',
    openingCash: 0,
    closingCashCalculated: 0,
    closingCashActual: 0,
    cashDifference: 0,
    openedAt: new Date().toISOString(),
    closedAt: null,
    transactionsCount: 0,
    totalSales: 0,
    totalCashSales: 0,
    totalCardSales: 0,
    totalMobileSales: 0,
    totalWalletSales: 0,
    totalRefunds: 0,
    cashInTotal: 0,
    cashOutTotal: 0,
  });

  const loadSessionsForLocation = async (locId: string) => {
    const response = await fetch(`/api/pos/sessions?locationId=${encodeURIComponent(locId)}&limit=50`, {
      headers: { Accept: 'application/json', ...authClient.getAuthHeaders() },
      credentials: 'include',
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error?.message || 'Unable to load POS sessions.');
    return Array.isArray(body?.sessions) ? body.sessions : [];
  };

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setServerLoading(true);
    setServerError('');
    setViewHistoryShift(null);
    setOpeningCashInput(convertCurrency(100).toFixed(2));
    resetReconciliationForm();

    void (async () => {
      try {
        const headers = { Accept: 'application/json', ...authClient.getAuthHeaders() };
        let loadedLocations: DbLocation[] = [];
        let canQueryLocations = true;

        const locRes = await fetch('/api/locations', { headers, credentials: 'include' });
        if (locRes.ok) {
          const locBody = await locRes.json().catch(() => null);
          loadedLocations = Array.isArray(locBody?.data) ? locBody.data : [];
        } else if (locRes.status === 403) {
          canQueryLocations = false;
        } else {
          const locBody = await locRes.json().catch(() => null);
          throw new Error(locBody?.error?.message || 'Unable to load store locations.');
        }

        if (cancelled) return;
        setDbLocations(loadedLocations);

        if (canQueryLocations && loadedLocations.length === 0) {
          const closed = buildEmptyClosedShift();
          setSelectedLocationId('');
          setPosShift(closed);
          syncPosShift(closed as PosShift);
          setPosShiftHistory([]);
          setActiveTab('open');
          return;
        }

        const preferredLocId =
          loadedLocations.find((l) => l.id === currentLocation?.id)?.id ||
          loadedLocations.find((l) => l.is_pos_enabled !== false)?.id ||
          loadedLocations[0]?.id ||
          currentLocation?.id ||
          '';

        setSelectedLocationId(preferredLocId);
        if (preferredLocId && preferredLocId !== currentLocation?.id) {
          setCurrentLocationId(preferredLocId);
        }

        const sessions = await loadSessionsForLocation(preferredLocId);
        if (cancelled) return;

        const mapped = sessions.map(mapServerShift);
        const activeShift = mapped.find((s: any) => s.status === 'Open') || mapped[0] || buildEmptyClosedShift();
        setPosShift(activeShift);
        syncPosShift(activeShift as PosShift);
        setPosShiftHistory(mapped.filter((s: any) => s.status === 'Closed'));
        setActiveTab(activeShift.status === 'Open' ? 'status' : 'open');
      } catch (error) {
        if (!cancelled) {
          setServerError(error instanceof Error ? error.message : 'Unable to load POS sessions.');
        }
      } finally {
        if (!cancelled) setServerLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDenomChange = (field: keyof CashDenominations, value: string) => {
    const val =
      field === 'coins'
        ? Math.max(0, parseFloat(value) || 0)
        : Math.max(0, Math.floor(Number(value) || 0));
    setDenominations((prev) => ({ ...prev, [field]: val }));
  };

  const handleLocationSelectionChange = async (newLocId: string) => {
    setSelectedLocationId(newLocId);
    setCurrentLocationId(newLocId);
    setServerError('');
    setServerLoading(true);
    try {
      const sessions = await loadSessionsForLocation(newLocId);
      const mapped = sessions.map(mapServerShift);
      const activeShift = mapped.find((s: any) => s.status === 'Open') || mapped[0] || buildEmptyClosedShift();
      setPosShift(activeShift);
      syncPosShift(activeShift as PosShift);
      setPosShiftHistory(mapped.filter((s: any) => s.status === 'Closed'));
      setActiveTab(activeShift.status === 'Open' ? 'status' : 'open');
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Unable to switch location sessions.');
    } finally {
      setServerLoading(false);
    }
  };

  const reloadActiveLocationSessions = async () => {
    const locId = selectedLocationId || currentLocation?.id || '';
    try {
      const sessions = await loadSessionsForLocation(locId);
      const mapped = sessions.map(mapServerShift);
      const activeShift = mapped.find((s: any) => s.status === 'Open') || mapped[0] || buildEmptyClosedShift();
      setPosShift(activeShift);
      syncPosShift(activeShift as PosShift);
      setPosShiftHistory(mapped.filter((s: any) => s.status === 'Closed'));
    } catch {
      // Preserve current state if refresh fails transiently
    }
  };

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError('');
    setServerLoading(true);
    const displayCash = Math.max(0, parseFloat(openingCashInput) || 0);
    const baseCash = toBaseCurrency(displayCash);
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...authClient.getAuthHeaders(),
    };

    try {
      let targetLocationId = selectedLocationId;

      if (dbLocations.length === 0) {
        const trimmedName = newLocationName.trim();
        const trimmedCode = newLocationCode.trim().toUpperCase();
        if (!trimmedName || !trimmedCode) {
          throw new Error('Please enter both a Store Location Name and Location Code.');
        }

        const locRes = await fetch('/api/locations', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            code: trimmedCode,
            name: trimmedName,
            type: 'Retail Store',
            is_pos_enabled: true,
            is_active: true,
            is_primary: true,
          }),
        });
        const locBody = await locRes.json().catch(() => null);
        if (!locRes.ok || !locBody?.data?.id) {
          throw new Error(locBody?.error?.message || 'Unable to create store location.');
        }
        targetLocationId = locBody.data.id;
        setDbLocations([locBody.data]);
        setSelectedLocationId(targetLocationId);
        setCurrentLocationId(targetLocationId);
      }

      if (!targetLocationId) {
        throw new Error('Please select a valid store location before opening a POS shift.');
      }

      const response = await fetch('/api/pos/sessions', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          locationId: targetLocationId,
          terminalId: 'Terminal 01',
          openingCash: baseCash.toFixed(2),
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error?.message || 'Unable to open POS shift.');
      const s = body?.session;
      const openedShift: PosShift = mapServerShift({
        ...s,
        cashier_name: s.cashier_name || cashierNameInput.trim() || 'Cashier',
      });
      setPosShift(openedShift);
      syncPosShift(openedShift);
      await refreshPosState(targetLocationId);
      onClose();
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Unable to open POS shift.');
    } finally {
      setServerLoading(false);
    }
  };

  const expectedCash = Number(posShift.closingCashCalculated || 0);
  const rawDifference = Math.round((activePrimaryBase - expectedCash) * 100) / 100;
  const isZeroVariance = Math.abs(rawDifference) < 0.01;
  const calculatedDifference = isZeroVariance ? 0 : rawDifference;

  // Step 1 -> Step 2 Validation
  const goToStep2 = () => {
    setSecondCountInput('');
    setDoubleCheckError('');
    setReconStep(2);
  };

  // Step 2 -> Step 3 Validation (Double Check Match Enforcement)
  const verifyStep2DoubleCheck = () => {
    const secVal = parseFloat(secondCountInput);
    if (!Number.isFinite(secVal) || secVal < 0) {
      setDoubleCheckError('Please enter a valid non-negative numeric second cash count for verification.');
      return;
    }
    if (Math.abs(secVal - activePrimaryDisplay) > 0.01) {
      setDoubleCheckError(
        `Count Mismatch! Primary count (${formatDisplayAmount(activePrimaryDisplay)}) does not match Second count (${formatDisplayAmount(secVal)}). Re-count drawer cash to confirm accuracy.`
      );
      return;
    }

    setDoubleCheckError('');
    // Auto-select variance reason based on diff
    if (isZeroVariance) {
      setVarianceReason('Balanced');
    } else if (calculatedDifference < 0) {
      setVarianceReason('Change Dispense Error');
    } else {
      setVarianceReason('Unrecorded Petty Expense');
    }
    setReconStep(3);
  };

  // Final Submit: Close Shift & Save Reconciliation
  const handleFinalReconciliationClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!posShift.id) return;
    setServerError('');
    setServerLoading(true);
    const secVal = parseFloat(secondCountInput);
    const secondCountBase = Number.isFinite(secVal) ? toBaseCurrency(secVal) : activePrimaryBase;

    try {
      const response = await fetch(`/api/pos/sessions/${encodeURIComponent(posShift.id)}/close`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...authClient.getAuthHeaders(),
          'Idempotency-Key': crypto.randomUUID(),
        },
        credentials: 'include',
        body: JSON.stringify({
          countedCash: activePrimaryBase.toFixed(2),
          secondCount: secondCountBase.toFixed(2),
          varianceReason,
          notes: closeNotes.trim() || undefined,
          denominations,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error?.message || 'Unable to close POS shift.');
      const s = body?.session;
      const closed = mapServerShift(s);
      setPosShift(closed);
      syncPosShift(closed);
      setPosShiftHistory((history) => [closed, ...history.filter((item: any) => item.id !== closed.id)]);
      await refreshPosState(selectedLocationId || currentLocation.id);
      onClose();
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Unable to close POS shift.');
    } finally {
      setServerLoading(false);
    }
  };

  const activeLocationName =
    dbLocations.find((l) => l.id === selectedLocationId)?.name || currentLocation.name;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pos-shift-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 rounded-none sm:rounded-2xl w-full sm:max-w-xl shadow-2xl overflow-hidden animate-in zoom-in-95 text-slate-900 dark:text-slate-100 h-[100dvh] sm:h-auto sm:max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="pos-shift-modal-title" className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                POS Register & Cashier Reconciliation
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {activeLocationName} • {posShift.terminalId || 'Terminal 01'} • Double-Check Audit
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Close shift modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 px-3 sm:px-4 text-xs font-semibold overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('status');
              setViewHistoryShift(null);
            }}
            className={`min-h-[44px] py-3 px-3 border-b-2 whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'status' ? 'border-blue-600 text-blue-600 dark:text-blue-400 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Shift Summary</span>
          </button>

          {posShift.status === 'Open' ? (
            <button
              type="button"
              onClick={() => {
                setActiveTab('close');
                resetReconciliationForm();
                setViewHistoryShift(null);
              }}
              className={`min-h-[44px] py-3 px-3 border-b-2 whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'close' ? 'border-rose-600 text-rose-600 dark:text-rose-400 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Cashier Reconciliation</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setActiveTab('open');
                setViewHistoryShift(null);
              }}
              className={`min-h-[44px] py-3 px-3 border-b-2 whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'open' ? 'border-blue-600 text-blue-600 dark:text-blue-400 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Open New Shift</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setActiveTab('history');
              setViewHistoryShift(null);
            }}
            className={`min-h-[44px] py-3 px-3 border-b-2 whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'history' ? 'border-blue-600 text-blue-600 dark:text-blue-400 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Past Shift Ledger ({posShiftHistory.length})</span>
          </button>
        </div>

        {/* Modal Scrollable Content */}
        <div className="flex-1 min-h-0 p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {serverError && (
            <div
              role="alert"
              className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-xl text-xs font-semibold flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="break-words min-w-0 flex-1">{serverError}</span>
            </div>
          )}

          {serverLoading && (
            <div className="p-3 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold">
              Syncing register state with POS server...
            </div>
          )}

          {/* TAB 1: STATUS SUMMARY */}
          {activeTab === 'status' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 sm:p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Active Terminal Register Status</p>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <span
                      className={`text-xs px-2.5 py-0.5 rounded-lg font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                        posShift.status === 'Open'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-xs ${posShift.status === 'Open' ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
                      {posShift.status} Shift
                    </span>
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Cashier: <strong>{posShift.cashierName || 'Unassigned'}</strong>
                    </span>
                  </div>
                </div>
                <div className="sm:text-right text-[11px] text-slate-500 dark:text-slate-400">
                  <p>Started: {new Date(posShift.openedAt).toLocaleTimeString()}</p>
                  <p className="font-mono text-[10px] mt-0.5 truncate">ID: {posShift.id || 'None'}</p>
                </div>
              </div>

              {/* Financial Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-3 bg-white dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Opening Float</span>
                  <p className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-0.5 ui-number">{formatCurrency(posShift.openingCash)}</p>
                </div>
                <div className="p-3 bg-white dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Expected Cash</span>
                  <p className="text-sm font-bold font-mono text-blue-600 dark:text-blue-400 mt-0.5 ui-number">{formatCurrency(posShift.closingCashCalculated)}</p>
                </div>
                <div className="p-3 bg-white dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Cash Paid-In (+)</span>
                  <p className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 ui-number">+{formatCurrency(posShift.cashInTotal || 0)}</p>
                </div>
                <div className="p-3 bg-white dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Cash Paid-Out (-)</span>
                  <p className="text-sm font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5 ui-number">-{formatCurrency(posShift.cashOutTotal || 0)}</p>
                </div>
              </div>

              {/* Quick Cash Movement & Statement Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={posShift.status !== 'Open' || !posShift.id}
                  onClick={() => setShowCashMovementModal(true)}
                  className="min-h-[44px] py-2.5 px-3 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>Record Cash In / Cash Out</span>
                </button>
                <button
                  type="button"
                  disabled={!posShift.id}
                  onClick={() => setSelectedReportShift(posShift)}
                  className="min-h-[44px] py-2.5 px-3 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-50 disabled:cursor-not-allowed text-sky-700 dark:text-sky-300 border border-sky-500/30 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>View Shift Report</span>
                </button>
              </div>

              {/* Tender breakdown */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <p className="font-bold text-slate-700 dark:text-slate-300 text-[11px] uppercase tracking-wider">Tender Method Breakdown (Server)</p>
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Cash Collections:</span>
                  <strong className="font-mono text-slate-900 dark:text-white ui-number">{formatCurrency(posShift.totalCashSales)}</strong>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Credit/Debit Card:</span>
                  <strong className="font-mono text-slate-900 dark:text-white ui-number">{formatCurrency(posShift.totalCardSales)}</strong>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Mobile Money / Fintech Wallet:</span>
                  <strong className="font-mono text-slate-900 dark:text-white ui-number">{formatCurrency(posShift.totalMobileSales + posShift.totalWalletSales)}</strong>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-700">
                  <span>Refunds Processed:</span>
                  <strong className="font-mono text-rose-600 dark:text-rose-400 ui-number">-{formatCurrency(posShift.totalRefunds)}</strong>
                </div>
              </div>

              {posShift.status === 'Open' ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('close');
                    setReconStep(1);
                  }}
                  className="w-full min-h-[44px] py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>Begin Double-Check Cashier Reconciliation</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('open')}
                  className="w-full min-h-[44px] py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                >
                  <Unlock className="w-4 h-4" />
                  <span>Open New Shift</span>
                </button>
              )}
            </div>
          )}

          {/* TAB 2: CASHIER RECONCILIATION MULTI-STEP FLOW */}
          {activeTab === 'close' && (
            <div className="space-y-4">
              {/* Stepper Progress Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-bold text-center">
                <div className={`p-2 rounded-lg border transition-all ${reconStep === 1 ? 'bg-blue-600 text-white border-blue-600' : reconStep > 1 ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800' : 'bg-slate-100 text-slate-400 border-slate-200 dark:bg-slate-800 dark:border-slate-700'}`}>
                  1. Count Cash
                </div>
                <div className={`p-2 rounded-lg border transition-all ${reconStep === 2 ? 'bg-blue-600 text-white border-blue-600' : reconStep > 2 ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800' : 'bg-slate-100 text-slate-400 border-slate-200 dark:bg-slate-800 dark:border-slate-700'}`}>
                  2. Double Check
                </div>
                <div className={`p-2 rounded-lg border transition-all ${reconStep === 3 ? 'bg-blue-600 text-white border-blue-600' : reconStep > 3 ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800' : 'bg-slate-100 text-slate-400 border-slate-200 dark:bg-slate-800 dark:border-slate-700'}`}>
                  3. Variance & Reason
                </div>
                <div className={`p-2 rounded-lg border transition-all ${reconStep === 4 ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-100 text-slate-400 border-slate-200 dark:bg-slate-800 dark:border-slate-700'}`}>
                  4. Post to Ledger
                </div>
              </div>

              {/* STEP 1: DENOMINATIONS & PRIMARY COUNT */}
              {reconStep === 1 && (
                <div className="space-y-4">
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-xl text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                    <Banknote className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Step 1 of 4: Primary Physical Cash Drawer Count</p>
                      <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                        Count physical bills & coins in drawer. Enter denomination quantities or enter total cash directly.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Expected Register Cash (Opening + Sales + Cash In - Cash Out - Refunds):</span>
                    <strong className="text-sm font-mono font-bold text-blue-600 dark:text-blue-400 ui-number">{formatCurrency(expectedCash)}</strong>
                  </div>

                  {/* Denomination Counter Matrix */}
                  <div className="bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-2.5">
                    <p className="font-bold text-slate-800 dark:text-white text-[11px] uppercase tracking-wider flex items-center justify-between">
                      <span>Denomination Bill Counter ({currencyDisplaySymbol})</span>
                      <span className="text-blue-600 dark:text-blue-400 font-mono font-bold ui-number">Sum: {formatDisplayAmount(denominationSumDisplay)}</span>
                    </p>

                    <div className={`grid grid-cols-2 gap-2 ${billDefinitions.length === 5 ? 'sm:grid-cols-3' : 'sm:grid-cols-4'}`}>
                      {billDefinitions.map((bill) => (
                        <div key={bill.key} className="p-2 bg-slate-50 dark:bg-slate-900/60 rounded-lg border border-slate-200 dark:border-slate-700">
                          <label className="block text-[10px] font-bold text-slate-500 mb-1">
                            {currencyDisplaySymbol}{bill.value} Bills
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            value={denominations[bill.key] || ''}
                            onChange={(e) => handleDenomChange(bill.key, e.target.value)}
                            placeholder="0"
                            className="w-full min-h-[44px] sm:min-h-[38px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg p-2 text-slate-900 dark:text-white font-mono text-xs font-bold ui-number"
                          />
                        </div>
                      ))}
                      <div className={`${billDefinitions.length === 5 ? 'col-span-1' : 'col-span-2'} p-2 bg-slate-50 dark:bg-slate-900/60 rounded-lg border border-slate-200 dark:border-slate-700`}>
                        <label className="block text-[10px] font-bold text-slate-500 mb-1">Loose Coins ({currencyDisplaySymbol} Total)</label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={denominations.coins || ''}
                          onChange={(e) => handleDenomChange('coins', e.target.value)}
                          placeholder="0.00"
                          className="w-full min-h-[44px] sm:min-h-[38px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg p-2 text-slate-900 dark:text-white font-mono text-xs font-bold ui-number"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Primary Total Override */}
                  <div className="space-y-1">
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold">Primary Counted Cash Total ({currencyDisplaySymbol}):</label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3.5 text-slate-400 font-bold text-sm">{currencyDisplaySymbol}</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={primaryCountInput !== '' ? primaryCountInput : denominationSumDisplay > 0 ? denominationSumDisplay.toFixed(2) : ''}
                        onChange={(e) => setPrimaryCountInput(e.target.value)}
                        placeholder={denominationSumDisplay > 0 ? denominationSumDisplay.toFixed(2) : '0.00'}
                        className="w-full min-h-[44px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-3 text-slate-900 dark:text-white text-base font-bold font-mono ui-number focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Auto-populated from bill counter above or enter total cash counted directly.
                    </p>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('status')}
                      className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-medium transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={goToStep2}
                      className="flex-1 min-h-[44px] py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold transition-colors shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Proceed to Step 2: Double-Check</span>
                      <ChevronRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: SECOND COUNT / DOUBLE CHECK ENFORCEMENT */}
              {reconStep === 2 && (
                <div className="space-y-4">
                  <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl text-blue-900 dark:text-blue-300 flex items-start gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Step 2 of 4: Mandatory Second Verification Count</p>
                      <p className="text-[11px] text-blue-700 dark:text-blue-400 mt-0.5">
                        Financial audit rule: A second physical count is required to verify the cash total ({formatDisplayAmount(activePrimaryDisplay)}) before closing.
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Primary Count Recorded:</span>
                      <strong className="font-mono text-slate-900 dark:text-white ui-number">{formatDisplayAmount(activePrimaryDisplay)}</strong>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Expected Register Cash:</span>
                      <strong className="font-mono text-blue-600 dark:text-blue-400 ui-number">{formatCurrency(expectedCash)}</strong>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">
                        Re-enter Second Count Total ({currencyDisplaySymbol}):
                      </label>
                      <div className="relative flex items-center">
                        <span className="absolute left-3.5 text-slate-400 font-bold text-sm">{currencyDisplaySymbol}</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          required
                          value={secondCountInput}
                          onChange={(e) => {
                            setSecondCountInput(e.target.value);
                            setDoubleCheckError('');
                          }}
                          placeholder="Re-enter count total..."
                          className="w-full min-h-[44px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-3 text-slate-900 dark:text-white text-base font-bold font-mono ui-number focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  </div>

                  {doubleCheckError && (
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 rounded-xl text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{doubleCheckError}</span>
                    </div>
                  )}

                  <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setReconStep(1)}
                      className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-medium transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      onClick={verifyStep2DoubleCheck}
                      className="flex-1 min-h-[44px] py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold transition-colors shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>Confirm Double-Check Verification</span>
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: VARIANCE REASON & NOTES */}
              {reconStep === 3 && (
                <div className="space-y-4">
                  <div className="p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Double-Checked Cash Count:</span>
                      <strong className="font-mono text-sm font-bold text-slate-900 dark:text-white ui-number">{formatCurrency(activePrimaryBase)}</strong>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Expected Cash in Drawer:</span>
                      <strong className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400 ui-number">{formatCurrency(expectedCash)}</strong>
                    </div>

                    <div
                      className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
                        isZeroVariance
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : calculatedDifference > 0
                          ? 'bg-blue-50 border-blue-200 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                      }`}
                    >
                      <span>Reconciliation Variance:</span>
                      <span className="font-mono text-sm ui-number">
                        {calculatedDifference > 0 ? '+' : ''}
                        {formatCurrency(calculatedDifference)}
                        {isZeroVariance
                          ? ' (Perfect Match)'
                          : calculatedDifference > 0
                          ? ' (Cash Overage)'
                          : ' (Cash Shortage)'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">
                        Variance Classification Reason:
                      </label>
                      <select
                        value={varianceReason}
                        onChange={(e) => setVarianceReason(e.target.value as any)}
                        className="w-full min-h-[44px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-blue-500"
                      >
                        <option value="Balanced">Balanced (Perfect Match / Zero Variance)</option>
                        <option value="Change Dispense Error">Change Dispense Error</option>
                        <option value="Unrecorded Petty Expense">Unrecorded Petty Expense</option>
                        <option value="Drawer Float Mismatch">Drawer Float Mismatch</option>
                        <option value="Counterfeit Bill">Counterfeit Bill Discovered</option>
                        <option value="Bank Deposit Transfer">Bank Deposit Transfer Adjustment</option>
                        <option value="Other">Other Unclassified Discrepancy</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">
                        End of Shift Reconciliation Notes:
                      </label>
                      <textarea
                        rows={2}
                        value={closeNotes}
                        onChange={(e) => setCloseNotes(e.target.value)}
                        placeholder="Enter explanatory audit comments for accounting..."
                        className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setReconStep(2)}
                      className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-medium transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReconStep(4)}
                      className="flex-1 min-h-[44px] py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold transition-colors shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Preview Ledger Journal Entry</span>
                      <ChevronRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 4: LEDGER POSTING PREVIEW & SERVER CLOSE */}
              {reconStep === 4 && (
                <form onSubmit={handleFinalReconciliationClose} className="space-y-4">
                  {/* Ledger Posting Card */}
                  <div className="bg-slate-900 text-white p-4 rounded-xl space-y-2.5 border border-slate-800 shadow-md">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-800 pb-2">
                      <span className="font-bold text-slate-200">Reconciliation Summary</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        SOURCE: POS_SESSION_RECONCILIATION
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1">
                      <div>
                        <span className="text-slate-400 block">Variance Classification:</span>
                        <strong className="text-emerald-400 font-mono">
                          {varianceReason || (isZeroVariance ? 'Balanced' : 'Other')}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Accounting Treatment:</span>
                        <strong className="text-emerald-400 font-mono">
                          {calculatedDifference < 0
                            ? 'Cash Shortage Expense'
                            : calculatedDifference > 0
                            ? 'Cash Overage Income'
                            : `POS Cash Drawer (${activeLocationName})`}
                        </strong>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-800 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400">Expected Register Cash:</span>
                        <span className="font-mono font-semibold text-slate-200 ui-number">{formatCurrency(expectedCash)}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400">Double-Checked Physical Count:</span>
                        <strong className="font-mono font-bold text-white ui-number">{formatCurrency(activePrimaryBase)}</strong>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400">Reconciliation Variance:</span>
                        <strong
                          className={`font-mono font-bold ui-number ${
                            isZeroVariance ? 'text-emerald-400' : calculatedDifference > 0 ? 'text-sky-400' : 'text-rose-400'
                          }`}
                        >
                          {calculatedDifference > 0 ? '+' : ''}
                          {formatCurrency(calculatedDifference)}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Server-Controlled Reconciliation</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Closing authorization, expected cash, counted cash, variance, and audit metadata are validated and persisted by the POS server.
                    </p>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
                    <button
                      type="button"
                      disabled={serverLoading}
                      onClick={() => setReconStep(3)}
                      className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-medium transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>
                    <button
                      type="submit"
                      disabled={serverLoading}
                      className="flex-1 min-h-[44px] py-3 px-4 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl font-bold transition-colors shadow-md flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>{serverLoading ? 'Closing Shift…' : 'Save Reconciliation & Close Register'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 3: PAST SHIFT LEDGER LOGS & AUDIT RECONCILIATIONS */}
          {activeTab === 'history' && (
            <div className="space-y-3">
              {viewHistoryShift ? (
                /* Detail view of selected past shift */
                <div className="space-y-3 bg-slate-50 dark:bg-slate-800/80 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setViewHistoryShift(null)}
                      className="min-h-[44px] px-2 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Shift History List</span>
                    </button>
                    <span className="font-mono text-[10px] text-slate-500 truncate max-w-[160px]">ID: {viewHistoryShift.id}</span>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Cashier:</span>
                      <strong className="text-slate-900 dark:text-white">{viewHistoryShift.cashierName}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Closed Time:</span>
                      <strong className="text-slate-900 dark:text-white">{new Date(viewHistoryShift.closedAt || viewHistoryShift.openedAt).toLocaleString()}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Expected Cash:</span>
                      <strong className="font-mono text-blue-600 dark:text-blue-400 ui-number">{formatCurrency(viewHistoryShift.closingCashCalculated)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Actual Counted Cash:</span>
                      <strong className="font-mono text-slate-900 dark:text-white ui-number">{formatCurrency(viewHistoryShift.closingCashActual || 0)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Cash Paid-In / Paid-Out:</span>
                      <strong className="font-mono text-slate-800 dark:text-slate-200 ui-number">
                        +{formatCurrency(viewHistoryShift.cashInTotal || 0)} / -{formatCurrency(viewHistoryShift.cashOutTotal || 0)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Variance:</span>
                      <strong className={`font-mono font-bold ui-number ${Math.abs(viewHistoryShift.cashDifference || 0) < 0.01 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {formatCurrency(viewHistoryShift.cashDifference || 0)}
                      </strong>
                    </div>

                    {viewHistoryShift.reconciliation && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1.5">
                        <p className="font-bold text-[11px] text-slate-700 dark:text-slate-300">Reconciliation Audit Trail:</p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          Verifier: <strong>{viewHistoryShift.reconciliation.verifierName || viewHistoryShift.closingActor || viewHistoryShift.cashierName}</strong>
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          Classification Reason: <strong className="text-blue-600 dark:text-blue-400">{viewHistoryShift.reconciliation.varianceReason || 'Balanced'}</strong>
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          Closed / Approved By: <strong>{viewHistoryShift.closingActor || viewHistoryShift.reconciliation.supervisorName || 'Authorized Closer'}</strong>
                        </p>
                        {viewHistoryShift.reconciliation.notes && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900/60 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                            Notes: {viewHistoryShift.reconciliation.notes}
                          </p>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedReportShift(viewHistoryShift)}
                      className="w-full min-h-[44px] mt-2 py-2.5 px-3 bg-sky-600 hover:bg-sky-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
                    >
                      <FileText className="w-4 h-4 shrink-0" />
                      <span>View & Print Reconciliation Report</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* List of history shifts */
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    Audit log of closed shift reconciliations and server-recorded cash activity:
                  </p>

                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
                    {posShiftHistory.length === 0 ? (
                      <div className="p-4 text-center text-slate-500 text-xs">No past shift reconciliations recorded yet.</div>
                    ) : (
                      posShiftHistory.map((shift) => {
                        const isBalanced = Math.abs(shift.cashDifference || 0) < 0.01;
                        return (
                          <button
                            key={shift.id}
                            type="button"
                            onClick={() => setViewHistoryShift(shift)}
                            className="w-full min-h-[52px] p-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left text-xs"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-slate-900 dark:text-white">{shift.cashierName}</span>
                                <span className="font-mono text-[10px] text-slate-400 truncate">({shift.id})</span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 ui-number">
                                {shift.closedAt ? new Date(shift.closedAt).toLocaleDateString() : 'Active'} • {shift.transactionsCount} bills
                              </p>
                            </div>

                            <div className="sm:text-right flex items-center justify-between sm:justify-end gap-3 shrink-0">
                              <div>
                                <p className="font-mono font-bold text-slate-900 dark:text-white ui-number">
                                  {formatCurrency(shift.closingCashActual || shift.closingCashCalculated)}
                                </p>
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold ui-number ${
                                    isBalanced
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                      : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                                  }`}
                                >
                                  {isBalanced ? 'Balanced' : `Variance: ${formatCurrency(shift.cashDifference || 0)}`}
                                </span>
                              </div>
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: OPEN NEW SHIFT */}
          {activeTab === 'open' && (
            <form onSubmit={handleOpenShift} className="space-y-4 text-xs">
              <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl text-blue-900 dark:text-blue-300">
                Opening a shift creates an authoritative POS session on the server and sets your starting cash drawer float.
              </div>

              {dbLocations.length > 0 ? (
                <div className="space-y-1">
                  <label className="block text-slate-700 dark:text-slate-300 font-semibold">Store / Register Location:</label>
                  <select
                    value={selectedLocationId}
                    onChange={(e) => void handleLocationSelectionChange(e.target.value)}
                    className="w-full min-h-[44px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl py-2 px-3 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-blue-500"
                  >
                    {dbLocations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.code}) · {loc.type}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl space-y-3">
                  <div>
                    <p className="font-bold text-amber-900 dark:text-amber-200">Store Location Setup Required</p>
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                      No retail branch exists for your organization yet. Create your first store location below to open your register.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2 space-y-1">
                      <label className="block text-slate-700 dark:text-slate-300 font-semibold">Store Location Name:</label>
                      <input
                        type="text"
                        required
                        value={newLocationName}
                        onChange={(e) => setNewLocationName(e.target.value)}
                        placeholder="Main Retail Store"
                        className="w-full min-h-[44px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl py-2 px-3 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-slate-700 dark:text-slate-300 font-semibold">Branch Code:</label>
                      <input
                        type="text"
                        required
                        value={newLocationCode}
                        onChange={(e) => setNewLocationCode(e.target.value.toUpperCase())}
                        placeholder="STR-01"
                        className="w-full min-h-[44px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl py-2 px-3 text-slate-900 dark:text-white text-xs font-mono uppercase focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-slate-700 dark:text-slate-300 font-semibold">Cashier Name:</label>
                <input
                  type="text"
                  required
                  value={cashierNameInput}
                  onChange={(e) => setCashierNameInput(e.target.value)}
                  className="w-full min-h-[44px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl py-2 px-3 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-slate-700 dark:text-slate-300 font-semibold">Opening Cash Float ({currencyDisplaySymbol}):</label>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-slate-400 font-bold text-sm">{currencyDisplaySymbol}</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    required
                    value={openingCashInput}
                    onChange={(e) => setOpeningCashInput(e.target.value)}
                    className="w-full min-h-[44px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl py-2 pl-10 pr-3 text-slate-900 dark:text-white text-sm font-bold font-mono ui-number focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={serverLoading}
                className="w-full min-h-[44px] py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors shadow-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <Unlock className="w-4 h-4" />
                <span>{dbLocations.length === 0 ? 'Create Store Location & Open Shift' : 'Open Shift & Activate Scanner Terminal'}</span>
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Sub-modals */}
      <CashMovementModal
        isOpen={showCashMovementModal}
        onClose={() => setShowCashMovementModal(false)}
        onSuccess={() => void reloadActiveLocationSessions()}
      />

      <ReconciliationReportModal
        shift={selectedReportShift}
        isOpen={!!selectedReportShift}
        onClose={() => setSelectedReportShift(null)}
      />
    </div>
  );
};
