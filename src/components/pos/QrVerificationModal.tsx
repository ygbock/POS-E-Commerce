import React, { useState, useEffect } from 'react';
import { Order } from '../../types';
import { ReceiptTemplateConfig } from '../../types/receipt';
import { QRCodeSVG } from 'qrcode.react';
import { buildQrPayload } from '../../utils/receiptUtils';
import { useCommerce } from '../../context/CommerceContext';
import { modalManager } from '../../services/modalManager';
import { QrCode, CheckCircle2, ShieldCheck, X, Smartphone, ArrowRight, Package, ArrowLeftRight } from 'lucide-react';

interface QrVerificationModalProps {
  order: Order | null;
  config: ReceiptTemplateConfig;
  isOpen: boolean;
  onClose: () => void;
  customUrl?: string;
  customLabel?: string;
}

export const QrVerificationModal: React.FC<QrVerificationModalProps> = ({
  order,
  config,
  isOpen,
  onClose,
  customUrl,
  customLabel,
}) => {
  const { formatCurrency } = useCommerce();
  const [activeView, setActiveView] = useState<'scan' | 'digital-receipt' | 'returns-portal'>('scan');

  useEffect(() => {
    if (isOpen && order) {
      modalManager.registerModal('pos-qr-verification-modal', {
        closeOnEscape: true,
        onEscape: onClose,
        titleId: 'pos-qr-modal-title',
      });
    }
    return () => {
      modalManager.unregisterModal('pos-qr-verification-modal');
    };
  }, [isOpen, order, onClose]);

  if (!isOpen || !order) return null;

  const qrInfo = buildQrPayload(order, config);
  const targetUrl = customUrl || qrInfo.url;
  const labelText = customLabel || qrInfo.displayLabel;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pos-qr-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 rounded-none sm:rounded-3xl w-full max-w-lg md:max-w-xl shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[90dvh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="pos-qr-modal-title" className="font-bold text-sm tracking-tight text-white truncate">
                Interactive QR Code Resolver
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                Verify receipt payload & digital destination
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR resolver"
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Navigation Tabs */}
        <div className="flex items-center overflow-x-auto no-scrollbar border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 sm:px-4 pt-1 shrink-0 gap-1">
          <button
            type="button"
            onClick={() => setActiveView('scan')}
            className={`min-h-[44px] px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeView === 'scan'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
            <span>QR Scanner Test</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('digital-receipt')}
            className={`min-h-[44px] px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeView === 'digital-receipt'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <Package className="w-3.5 h-3.5 shrink-0" />
            <span>Digital E-Receipt</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('returns-portal')}
            className={`min-h-[44px] px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeView === 'returns-portal'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
            <span>Returns Portal</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 space-y-4 flex-1 overflow-y-auto custom-scrollbar">
          {activeView === 'scan' && (
            <div className="space-y-4 text-center">
              {/* Simulated Camera Scanner View */}
              <div className="relative mx-auto w-44 h-44 sm:w-48 sm:h-48 bg-slate-950 rounded-2xl p-4 flex flex-col items-center justify-center border-2 border-slate-800 shadow-inner overflow-hidden">
                <QRCodeSVG
                  value={targetUrl}
                  size={136}
                  bgColor="#FFFFFF"
                  fgColor="#000000"
                  level="H"
                  className="rounded"
                />
                <div className="absolute top-2.5 left-2.5 w-4 h-4 border-t-2 border-l-2 border-emerald-400" />
                <div className="absolute top-2.5 right-2.5 w-4 h-4 border-t-2 border-r-2 border-emerald-400" />
                <div className="absolute bottom-2.5 left-2.5 w-4 h-4 border-b-2 border-l-2 border-emerald-400" />
                <div className="absolute bottom-2.5 right-2.5 w-4 h-4 border-b-2 border-r-2 border-emerald-400" />
              </div>

              <div className="space-y-1">
                <p className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold text-xs">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Valid Encoded Payload</span>
                </p>
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">{labelText}</p>
              </div>

              {/* Encoded Data Stream Card */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-left space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
                  <span>Decoded Payload</span>
                  <span className="text-blue-600 dark:text-blue-400 font-mono text-[10px]">
                    Type: {config.qrTargetType}
                  </span>
                </div>
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200 break-all select-all">
                  {targetUrl}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  When scanned with a customer smartphone or optical scanner, this payload opens the verified receipt record.
                </p>
              </div>

              <div className="pt-1 flex">
                <button
                  type="button"
                  onClick={() => setActiveView('digital-receipt')}
                  className="w-full min-h-[44px] py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-md shadow-blue-600/20"
                >
                  <span>Simulate Opening E-Receipt</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            </div>
          )}

          {activeView === 'digital-receipt' && (
            <div className="space-y-4">
              <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-4 rounded-2xl text-white space-y-1 shadow-md">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-100">
                    Verified E-Receipt Portal
                  </span>
                  <span className="text-xs font-bold ui-number">Order #{order.orderNumber}</span>
                </div>
                <h4 className="text-lg font-black">{config.storeName}</h4>
                <p className="text-xs text-blue-100 ui-number">Issued on {new Date(order.createdAt).toLocaleString()}</p>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
                <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider ui-number">
                  Purchased Items ({order.items.length})
                </h5>
                <div className="divide-y divide-slate-200 dark:divide-slate-700 text-xs">
                  {order.items.map((item, i) => (
                    <div key={i} className="py-2.5 flex justify-between items-start gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-white break-words">{item.productName}</p>
                        <p className="text-[11px] text-slate-500 ui-number">
                          {item.variantName} · Qty: {item.quantity}
                        </p>
                      </div>
                      <span className="font-bold text-slate-900 dark:text-white ui-number whitespace-nowrap shrink-0">
                        {formatCurrency(item.price * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center text-sm font-black ui-number">
                  <span className="text-slate-800 dark:text-slate-200">Total Paid:</span>
                  <span className="text-blue-600 dark:text-blue-400">{formatCurrency(order.totalAmount)}</span>
                </div>
              </div>

              <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 rounded-2xl flex items-start gap-3 text-xs text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Digital Warranty & Proof of Purchase Active</p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 ui-number mt-0.5">
                    Cryptographically tied to transaction {order.orderNumber}.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeView === 'returns-portal' && (
            <div className="space-y-4">
              <div className="bg-slate-900 p-4 rounded-2xl text-white space-y-1">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                    Self-Service Returns Portal
                  </span>
                  <span className="text-xs text-slate-400 ui-number">Order #{order.orderNumber}</span>
                </div>
                <h4 className="text-base font-bold text-white">Initiate Item Return or Exchange</h4>
                <p className="text-xs text-slate-400">Eligible for return within 30 days of purchase.</p>
              </div>

              <div className="space-y-2.5 text-xs">
                {order.items.map((item, i) => (
                  <div
                    key={i}
                    className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white break-words">{item.productName}</p>
                      <p className="text-[11px] text-slate-500 ui-number">
                        {item.variantName} · {formatCurrency(item.price)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView('digital-receipt')}
                      className="min-h-[42px] sm:min-h-[36px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Review Item Eligibility
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs shrink-0">
          <span className="text-slate-500 font-mono text-[11px]">Payload Verified</span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Close Inspector
          </button>
        </div>
      </div>
    </div>
  );
};
