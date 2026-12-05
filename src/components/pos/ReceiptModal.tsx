import React, { useState, useEffect } from 'react';
import { modalManager } from '../../services/modalManager';
import { Order } from '../../types';
import {
  ReceiptTemplateConfig,
  DEFAULT_RECEIPT_CONFIG,
  ReceiptTemplateType,
  QrCodeTargetType,
} from '../../types/receipt';
import { ReceiptTemplateEngine } from './ReceiptTemplateEngine';
import { QrVerificationModal } from './QrVerificationModal';
import {
  Printer,
  Check,
  X,
  QrCode,
  Code2,
  Sliders,
  Clock,
  Receipt,
  Smartphone,
  Gift,
  ChefHat,
  FileText,
  RotateCcw,
} from 'lucide-react';

interface ReceiptModalProps {
  order: Order | null;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ order, onClose }) => {
  const [config, setConfig] = useState<ReceiptTemplateConfig>(DEFAULT_RECEIPT_CONFIG);
  const [showConfigDrawer, setShowConfigDrawer] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrModalUrl, setQrModalUrl] = useState('');
  const [qrModalLabel, setQrModalLabel] = useState('');

  // Coordinate registration with modalManager for stacked modal handling & POS hotkey suppression
  useEffect(() => {
    if (order) {
      modalManager.registerModal('pos-receipt-modal', {
        closeOnEscape: true,
        onEscape: onClose,
        titleId: 'pos-receipt-modal-title',
      });
    }
    return () => {
      if (order) {
        modalManager.unregisterModal('pos-receipt-modal');
      }
    };
  }, [order, onClose]);

  if (!order) return null;

  const handlePrint = () => {
    window.print();
  };

  const handleOpenQrModal = (url: string, label: string) => {
    setQrModalUrl(url);
    setQrModalLabel(label);
    setQrModalOpen(true);
  };

  const templates: {
    type: ReceiptTemplateType;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { type: 'standard80mm', label: '80mm Standard', shortLabel: '80mm Std', icon: Receipt },
    { type: 'compact58mm', label: '58mm Mobile', shortLabel: '58mm', icon: Smartphone },
    { type: 'gift', label: 'Gift Receipt', shortLabel: 'Gift', icon: Gift },
    { type: 'kitchen', label: 'Kitchen Ticket', shortLabel: 'Kitchen', icon: ChefHat },
    { type: 'invoice', label: 'A4 Tax Invoice', shortLabel: 'A4 Invoice', icon: FileText },
  ];

  const useWideDialog = showConfigDrawer || config.templateType === 'invoice';

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6 overflow-hidden print:p-0 print:bg-white print:static"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-receipt-modal-title"
      >
        <div
          className={`bg-white dark:bg-slate-900 border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 rounded-none sm:rounded-3xl w-full shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[92dvh] transition-all print:max-w-none print:h-auto print:shadow-none print:border-none print:rounded-none print:max-h-none ${
            useWideDialog ? 'sm:max-w-3xl lg:max-w-4xl' : 'sm:max-w-2xl'
          }`}
        >
          {/* Top Control Bar (Hidden on Print) */}
          <div className="px-3.5 sm:px-5 py-3 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0 print:hidden">
            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {order.isPendingSync ? (
                  <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                ) : (
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                    <Check className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <h3 id="pos-receipt-modal-title" className="font-bold text-sm sm:text-base tracking-tight truncate">
                    {order.isPendingSync ? 'Offline - Sale Queued' : 'Receipt Generator & Printer'}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-400 truncate ui-number">
                    {order.isPendingSync
                      ? 'Queued locally until connection returns'
                      : `Transaction #${order.orderNumber}`}
                  </p>
                </div>
              </div>

              {/* Mobile Close Button (Top-right inside header row) */}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close receipt modal"
                className="sm:hidden w-11 h-11 flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Header Utility Actions */}
            <div className="flex items-center gap-2 shrink-0 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setConfig({ ...config, showEscPosPreview: !config.showEscPosPreview })}
                aria-pressed={config.showEscPosPreview}
                className={`min-h-[40px] sm:min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border whitespace-nowrap shrink-0 ${
                  config.showEscPosPreview
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : 'bg-slate-800 text-slate-300 hover:text-white border-slate-700'
                }`}
                title="Toggle raw ESC/POS command stream preview"
              >
                <Code2 className="w-3.5 h-3.5 shrink-0" />
                <span>ESC/POS Raw</span>
              </button>

              <button
                type="button"
                onClick={() => setShowConfigDrawer(!showConfigDrawer)}
                aria-expanded={showConfigDrawer}
                className={`min-h-[40px] sm:min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border whitespace-nowrap shrink-0 ${
                  showConfigDrawer
                    ? 'bg-blue-600 text-white border-blue-500'
                    : 'bg-slate-800 text-slate-300 hover:text-white border-slate-700'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 shrink-0" />
                <span>Customize</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="hidden sm:inline-flex min-h-[38px] px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold items-center gap-1.5 transition-all cursor-pointer shadow-sm whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>Print</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close receipt modal"
                className="hidden sm:flex w-10 h-10 items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Template Switcher Tabs (Hidden on Print) */}
          <div className="bg-slate-100 dark:bg-slate-950 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 shrink-0 print:hidden overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1.5 min-w-max">
              {templates.map((tmpl) => {
                const Icon = tmpl.icon;
                const active = config.templateType === tmpl.type;
                return (
                  <button
                    key={tmpl.type}
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        templateType: tmpl.type,
                        paperWidthMm: tmpl.type === 'compact58mm' ? 58 : tmpl.type === 'invoice' ? 210 : 80,
                      })
                    }
                    className={`min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs border border-slate-200 dark:border-slate-700'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-white/60 dark:hover:bg-slate-900 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">{tmpl.label}</span>
                    <span className="sm:hidden">{tmpl.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Responsive Body: Single vertical scroll on mobile (< md), Side-by-side split on tablet/desktop (md+) */}
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden print:overflow-visible">
            {/* Interactive Customizer Panel */}
            {showConfigDrawer && (
              <div className="w-full md:w-[300px] lg:w-[340px] shrink-0 bg-slate-50 dark:bg-slate-800/80 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 p-4 space-y-4 md:overflow-y-auto custom-scrollbar print:hidden">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-2.5">
                  <span className="font-bold text-slate-900 dark:text-white text-xs flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Template & QR Settings</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfig(DEFAULT_RECEIPT_CONFIG)}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                </div>

                {/* Store Header & Tax */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-3">
                  <div>
                    <label
                      htmlFor="receipt-store-name"
                      className="block font-semibold text-slate-700 dark:text-slate-300 text-xs mb-1"
                    >
                      Store Name
                    </label>
                    <input
                      id="receipt-store-name"
                      type="text"
                      value={config.storeName}
                      onChange={(e) => setConfig({ ...config, storeName: e.target.value })}
                      className="w-full min-h-[44px] sm:min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm sm:text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="receipt-tax-id"
                      className="block font-semibold text-slate-700 dark:text-slate-300 text-xs mb-1"
                    >
                      Tax ID / VAT #
                    </label>
                    <input
                      id="receipt-tax-id"
                      type="text"
                      value={config.taxRegistrationNumber}
                      onChange={(e) => setConfig({ ...config, taxRegistrationNumber: e.target.value })}
                      className="w-full min-h-[44px] sm:min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm sm:text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {/* QR Target Action & Size */}
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="receipt-qr-target"
                      className="block font-semibold text-slate-700 dark:text-slate-300 text-xs mb-1"
                    >
                      QR Code Target Action
                    </label>
                    <select
                      id="receipt-qr-target"
                      value={config.qrTargetType}
                      onChange={(e) => setConfig({ ...config, qrTargetType: e.target.value as QrCodeTargetType })}
                      className="w-full min-h-[44px] sm:min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm sm:text-xs text-slate-900 dark:text-white font-medium"
                    >
                      <option value="e-receipt">Digital E-Receipt & Warranty</option>
                      <option value="returns-portal">Self-Service Returns Portal</option>
                      <option value="feedback-survey">Customer Feedback & Survey</option>
                      <option value="tax-verification">Official Fiscal Tax Verification</option>
                      <option value="custom-url">Custom Web Link</option>
                    </select>
                  </div>

                  {config.qrTargetType === 'custom-url' && (
                    <div>
                      <label
                        htmlFor="receipt-custom-qr-url"
                        className="block font-semibold text-slate-700 dark:text-slate-300 text-xs mb-1"
                      >
                        Custom QR Destination URL
                      </label>
                      <input
                        id="receipt-custom-qr-url"
                        type="url"
                        placeholder="https://yourstore.com/target"
                        value={config.customQrUrl || ''}
                        onChange={(e) => setConfig({ ...config, customQrUrl: e.target.value })}
                        className="w-full min-h-[44px] sm:min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm sm:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <label
                        htmlFor="receipt-qr-size"
                        className="font-semibold text-slate-700 dark:text-slate-300"
                      >
                        QR Code Size
                      </label>
                      <span className="font-mono text-slate-600 dark:text-slate-400 ui-number">
                        {config.qrCodeSize}px
                      </span>
                    </div>
                    <input
                      id="receipt-qr-size"
                      type="range"
                      min="80"
                      max="180"
                      value={config.qrCodeSize}
                      onChange={(e) => setConfig({ ...config, qrCodeSize: Number(e.target.value) })}
                      className="w-full accent-blue-600 h-2 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Display Toggles */}
                <div className="space-y-2">
                  <span className="block font-semibold text-slate-700 dark:text-slate-300 text-xs">
                    Display Options
                  </span>
                  <div className="grid grid-cols-2 md:grid-cols-1 gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    <label className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showItemSkus}
                        onChange={(e) => setConfig({ ...config, showItemSkus: e.target.checked })}
                        className="w-4 h-4 accent-blue-600 rounded shrink-0"
                      />
                      <span className="truncate">Item SKUs</span>
                    </label>
                    <label className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showCashierName}
                        onChange={(e) => setConfig({ ...config, showCashierName: e.target.checked })}
                        className="w-4 h-4 accent-blue-600 rounded shrink-0"
                      />
                      <span className="truncate">Cashier Name</span>
                    </label>
                    <label className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showCustomerDetails}
                        onChange={(e) => setConfig({ ...config, showCustomerDetails: e.target.checked })}
                        className="w-4 h-4 accent-blue-600 rounded shrink-0"
                      />
                      <span className="truncate">Customer Info</span>
                    </label>
                    <label className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showLoyaltyPoints}
                        onChange={(e) => setConfig({ ...config, showLoyaltyPoints: e.target.checked })}
                        className="w-4 h-4 accent-blue-600 rounded shrink-0"
                      />
                      <span className="truncate">Loyalty Points</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* Receipt Preview Canvas Body */}
            <div className="flex-1 min-w-0 p-3.5 sm:p-5 md:p-6 bg-slate-100 dark:bg-slate-950/60 md:overflow-y-auto custom-scrollbar print:p-0 print:bg-white">
              <ReceiptTemplateEngine
                order={order}
                config={config}
                onOpenQrVerificationModal={handleOpenQrModal}
              />
            </div>
          </div>

          {/* Footer Actions — Compact thumb bar on mobile, spacious bar on tablet/desktop (Hidden on Print) */}
          <div className="px-3.5 sm:px-5 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={() => handleOpenQrModal('', '')}
              className="min-h-[44px] sm:min-h-[42px] px-3 sm:px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <QrCode className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="hidden sm:inline">Test QR Code Resolver</span>
              <span className="sm:hidden">Test QR</span>
            </button>

            <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] sm:min-h-[42px] px-3.5 sm:px-4 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white border border-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">Done / Next Sale</span>
                <span className="sm:hidden">Done</span>
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[42px] px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-md shadow-blue-600/20 whitespace-nowrap"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Print Thermal Receipt</span>
                <span className="sm:hidden">Print Receipt</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive QR Code Inspector Modal */}
      <QrVerificationModal
        order={order}
        config={config}
        isOpen={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        customUrl={qrModalUrl}
        customLabel={qrModalLabel}
      />
    </>
  );
};
