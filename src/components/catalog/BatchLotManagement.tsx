import React, { useState } from 'react';
import {
  Clock,
  Plus,
  Search,
  Building2,
  Check,
  X,
  Hourglass,
} from 'lucide-react';
import { BatchLotRecord, BranchLocationId } from '../../types';
import { useCommerce } from '../../context/CommerceContext';

export const BatchLotManagement: React.FC = () => {
  const { batchLots, addBatchLot, updateBatchLot, deleteBatchLot, disposeExpiredBatch, products, locations, formatCurrency } = useCommerce();
  const [searchQuery, setSearchQuery] = useState('');
  const [expiryFilter, setExpiryFilter] = useState<'All' | 'Critical' | 'Warning' | 'Healthy'>('All');
  const [locationFilter, setLocationFilter] = useState<string>('All');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<BatchLotRecord | null>(null);

  // Form State
  const [batchNumber, setBatchNumber] = useState('');
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id || '');
  const [selectedVariantId, setSelectedVariantId] = useState(products[0]?.variants[0]?.id || '');
  const [targetLocationId, setTargetLocationId] = useState<BranchLocationId>(locations[0]?.id as BranchLocationId);
  const [initialQuantity, setInitialQuantity] = useState(100);
  const [remainingQuantity, setRemainingQuantity] = useState(100);
  const [unitCost, setUnitCost] = useState(10);
  const [manufactureDate, setManufactureDate] = useState(new Date().toISOString().split('T')[0]);
  const [expiryDate, setExpiryDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 12);
    return d.toISOString().split('T')[0];
  });
  const [supplierName, setSupplierName] = useState('');
  const [notes, setNotes] = useState('');

  const currentProd = products.find((p) => p.id === selectedProductId);
  const currentVar = currentProd?.variants.find((v) => v.id === selectedVariantId);

  const getDaysUntilExpiry = (expStr: string) => {
    const exp = new Date(expStr).getTime();
    const now = Date.now();
    const diff = exp - now;
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  };

  const getExpirySeverity = (days: number) => {
    if (days <= 0) return { label: 'Expired', level: 'Critical', bg: 'bg-rose-50 text-rose-700 border-rose-200' };
    if (days <= 45) return { label: `Expiring Soon (${days}d)`, level: 'Critical', bg: 'bg-rose-50 text-rose-700 border-rose-200' };
    if (days <= 90) return { label: `${days} Days Left`, level: 'Warning', bg: 'bg-amber-50 text-amber-700 border-amber-200' };
    return { label: `${days} Days Left`, level: 'Healthy', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  };

  const filteredLots = batchLots.filter((lot) => {
    const matchesSearch =
      lot.batchNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      lot.productName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      lot.sku.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (lot.supplierName && lot.supplierName.toLowerCase().includes(searchQuery.toLowerCase()));

    const days = getDaysUntilExpiry(lot.expiryDate);
    const severity = getExpirySeverity(days);
    const matchesExpiry = expiryFilter === 'All' || severity.level === expiryFilter;
    const matchesLoc = locationFilter === 'All' || lot.locationId === locationFilter;

    return matchesSearch && matchesExpiry && matchesLoc;
  });

  const openCreate = () => {
    setEditingBatch(null);
    setBatchNumber(`LOT-${Date.now().toString(36).toUpperCase()}`);
    setSelectedProductId(products[0]?.id || '');
    setSelectedVariantId(products[0]?.variants[0]?.id || '');
    setTargetLocationId(locations[0]?.id as BranchLocationId);
    setInitialQuantity(100);
    setRemainingQuantity(100);
    setUnitCost(15);
    setManufactureDate(new Date().toISOString().split('T')[0]);
    const d = new Date();
    d.setMonth(d.getMonth() + 12);
    setExpiryDate(d.toISOString().split('T')[0]);
    setSupplierName('');
    setNotes('');
    setIsCreateModalOpen(true);
  };

  const openEdit = (lot: BatchLotRecord) => {
    setEditingBatch(lot);
    setBatchNumber(lot.batchNumber);
    setSelectedProductId(lot.productId);
    setSelectedVariantId(lot.variantId);
    setTargetLocationId(lot.locationId);
    setInitialQuantity(lot.initialQuantity);
    setRemainingQuantity(lot.remainingQuantity);
    setUnitCost(lot.unitCost);
    setManufactureDate(lot.manufactureDate || '');
    setExpiryDate(lot.expiryDate);
    setSupplierName(lot.supplierName || '');
    setNotes(lot.notes || '');
    setIsCreateModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProd || !currentVar) return;

    const loc = locations.find((l) => l.id === targetLocationId);

    if (editingBatch) {
      updateBatchLot({
        ...editingBatch,
        batchNumber,
        initialQuantity: Number(initialQuantity),
        remainingQuantity: Number(remainingQuantity),
        unitCost: Number(unitCost),
        manufactureDate,
        expiryDate,
        supplierName,
        notes,
      });
    } else {
      const newLot: BatchLotRecord = {
        id: `lot-${Date.now()}`,
        batchNumber,
        productId: currentProd.id,
        productName: currentProd.name,
        variantId: currentVar.id,
        variantName: currentVar.name,
        sku: currentVar.sku,
        locationId: targetLocationId,
        locationName: loc?.name || targetLocationId,
        initialQuantity: Number(initialQuantity),
        remainingQuantity: Number(remainingQuantity),
        unitCost: Number(unitCost),
        manufactureDate,
        expiryDate,
        supplierName,
        notes,
      };
      addBatchLot(newLot);
    }
    setIsCreateModalOpen(false);
  };

  return (
    <div className="space-y-4 sm:space-y-6 min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm">
        <div className="min-w-0">
          <div className="flex items-start sm:items-center space-x-2.5">
            <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shrink-0">
              <Hourglass className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Batch &amp; Lot Expiry Tracking</h2>
              <p className="text-xs text-slate-500">
                FEFO automated rotation, expiration alerts, food/coffee roast dates, and batch lot valuations
              </p>
            </div>
          </div>
        </div>

        <div className="w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={openCreate}
            className="w-full sm:w-auto min-h-[44px] flex items-center justify-center space-x-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-sm shadow-blue-200 transition-colors shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Batch Lot</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-center gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
        <div className="relative sm:col-span-2 lg:flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search batch lots"
            placeholder="Search lot number, item name, supplier..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[40px] pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white"
          />
        </div>

        {/* Expiry Risk Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 min-w-0">
          <label htmlFor="batch-expiry-filter" className="text-xs text-slate-500 font-semibold whitespace-nowrap">
            Expiry Risk:
          </label>
          <select
            id="batch-expiry-filter"
            value={expiryFilter}
            onChange={(e) => setExpiryFilter(e.target.value as any)}
            className="w-full lg:w-auto min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
          >
            <option value="All">All Batches ({batchLots.length})</option>
            <option value="Critical">Critical (&lt;45 days / Expired)</option>
            <option value="Warning">Warning (45-90 days)</option>
            <option value="Healthy">Healthy (&gt;90 days)</option>
          </select>
        </div>

        {/* Location Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 min-w-0">
          <label htmlFor="batch-location-filter" className="text-xs text-slate-500 font-semibold whitespace-nowrap">
            Location:
          </label>
          <select
            id="batch-location-filter"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="w-full lg:w-auto min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
          >
            <option value="All">All Branches</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Batches Responsive Cards (< lg) + Table (>= lg) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        {/* Mobile & Tablet Card Grid (< lg) */}
        <div className="lg:hidden">
          {filteredLots.length === 0 ? (
            <div className="p-10 text-center text-slate-400 text-xs">
              No batch lots match your current filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 sm:p-4">
              {filteredLots.map((lot) => {
                const days = getDaysUntilExpiry(lot.expiryDate);
                const severity = getExpirySeverity(days);
                const fillPercent = Math.min(100, Math.round((lot.remainingQuantity / Math.max(1, lot.initialQuantity)) * 100));

                return (
                  <div
                    key={lot.id}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs shadow-2xs flex flex-col justify-between"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 truncate">
                          {lot.batchNumber}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${severity.bg}`}
                        >
                          <Clock className="w-3 h-3" />
                          {severity.label}
                        </span>
                      </div>

                      <div>
                        <p className="font-bold text-slate-900 text-sm leading-snug">{lot.productName}</p>
                        <p className="text-[11px] text-slate-500">
                          {lot.variantName} <span className="font-mono text-slate-400">({lot.sku})</span>
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                        <div className="min-w-0">
                          <span className="text-slate-400 block">Location</span>
                          <span className="flex items-center gap-1 text-slate-700 font-medium truncate">
                            <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{lot.locationName}</span>
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-400 block">Unit Cost</span>
                          <span className="font-mono font-bold text-slate-900 ui-number">
                            {formatCurrency(lot.unitCost)}
                          </span>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span className="font-bold text-slate-900 ui-number">{lot.remainingQuantity} left</span>
                          <span className="text-slate-400 ui-number">of {lot.initialQuantity} · Exp: {lot.expiryDate}</span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-200">
                          <div
                            className={`h-full rounded-full ${
                              fillPercent < 25 ? 'bg-rose-500' : fillPercent < 50 ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}
                            style={{ width: `${fillPercent}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2.5 border-t border-slate-100">
                      {lot.remainingQuantity > 0 && days <= 45 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Are you sure you want to write off and dispose ${lot.remainingQuantity} expired/expiring units of batch ${lot.batchNumber}?`)) {
                              disposeExpiredBatch(lot.id, 'Disposed from Batch Lot table');
                            }
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold border border-rose-200 transition-colors cursor-pointer"
                        >
                          Dispose Expired
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEdit(lot)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Adjust Lot
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Remove batch lot record ${lot.batchNumber}?`)) {
                            deleteBatchLot(lot.id);
                          }
                        }}
                        className="min-h-[38px] min-w-[38px] p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors flex items-center justify-center cursor-pointer"
                        aria-label={`Delete batch ${lot.batchNumber}`}
                        title="Delete Batch Record"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Table (>= lg) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider text-[10px] border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Batch / Lot #</th>
                <th className="py-3 px-4">Product &amp; SKU</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Remaining / Initial</th>
                <th className="py-3 px-4">Unit Cost</th>
                <th className="py-3 px-4">Expiry &amp; Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLots.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 text-xs">
                    No batch lots match your current filters.
                  </td>
                </tr>
              ) : (
                filteredLots.map((lot) => {
                  const days = getDaysUntilExpiry(lot.expiryDate);
                  const severity = getExpirySeverity(days);
                  const fillPercent = Math.min(100, Math.round((lot.remainingQuantity / Math.max(1, lot.initialQuantity)) * 100));

                  return (
                    <tr key={lot.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                          {lot.batchNumber}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900 line-clamp-1">{lot.productName}</p>
                        <p className="text-[11px] text-slate-500">
                          {lot.variantName} <span className="font-mono text-slate-400">({lot.sku})</span>
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <span className="flex items-center gap-1.5 text-slate-700">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          {lot.locationName}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div>
                          <div className="flex items-center justify-between text-[11px] mb-1">
                            <span className="font-bold text-slate-900 ui-number">{lot.remainingQuantity} left</span>
                            <span className="text-slate-400 ui-number">of {lot.initialQuantity}</span>
                          </div>
                          <div className="w-28 bg-slate-100 h-1.5 rounded-full overflow-hidden border border-slate-200">
                            <div
                              className={`h-full rounded-full ${
                                fillPercent < 25 ? 'bg-rose-500' : fillPercent < 50 ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                              style={{ width: `${fillPercent}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900 ui-number">
                        {formatCurrency(lot.unitCost)}
                      </td>
                      <td className="py-3 px-4">
                        <div>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${severity.bg}`}
                          >
                            <Clock className="w-3 h-3" />
                            {severity.label}
                          </span>
                          <p className="text-[10px] text-slate-400 mt-0.5">Exp: {lot.expiryDate}</p>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end space-x-1.5">
                          {lot.remainingQuantity > 0 && days <= 45 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (confirm(`Are you sure you want to write off and dispose ${lot.remainingQuantity} expired/expiring units of batch ${lot.batchNumber}?`)) {
                                  disposeExpiredBatch(lot.id, 'Disposed from Batch Lot table');
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold border border-rose-200 transition-colors cursor-pointer"
                              title="Write off expired stock and remove from active inventory"
                            >
                              Dispose Expired
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(lot)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Adjust Lot
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Remove batch lot record ${lot.batchNumber}?`)) {
                                deleteBatchLot(lot.id);
                              }
                            }}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            aria-label={`Delete batch ${lot.batchNumber}`}
                            title="Delete Batch Record"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Batch Lot Modal */}
      {isCreateModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
          aria-labelledby="batch-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl text-slate-900 flex flex-col my-auto">
            <div className="p-4 sm:p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50 gap-2">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shrink-0">
                  <Hourglass className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 id="batch-modal-title" className="text-base font-bold text-slate-900 truncate">
                    {editingBatch ? 'Adjust Batch Lot Record' : 'Create New Batch / Lot'}
                  </h3>
                  <p className="text-xs text-slate-500">Record production batch, expiry date, and unit cost</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                aria-label="Close batch dialog"
                className="p-2 rounded-lg min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Batch / Lot Number *</label>
                  <input
                    type="text"
                    required
                    value={batchNumber}
                    onChange={(e) => setBatchNumber(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 font-mono focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Location *</label>
                  <select
                    value={targetLocationId}
                    onChange={(e) => setTargetLocationId(e.target.value as BranchLocationId)}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Product *</label>
                  <select
                    value={selectedProductId}
                    disabled={!!editingBatch}
                    onChange={(e) => {
                      setSelectedProductId(e.target.value);
                      const p = products.find((prod) => prod.id === e.target.value);
                      setSelectedVariantId(p?.variants[0]?.id || '');
                    }}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white disabled:opacity-50"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Variant / SKU *</label>
                  <select
                    value={selectedVariantId}
                    disabled={!!editingBatch}
                    onChange={(e) => setSelectedVariantId(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white disabled:opacity-50"
                  >
                    {currentProd?.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.sku})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Qty</label>
                  <input
                    type="number"
                    min="1"
                    value={initialQuantity}
                    onChange={(e) => setInitialQuantity(Number(e.target.value))}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Remaining Qty</label>
                  <input
                    type="number"
                    min="0"
                    value={remainingQuantity}
                    onChange={(e) => setRemainingQuantity(Number(e.target.value))}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unit Cost ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={unitCost}
                    onChange={(e) => setUnitCost(Number(e.target.value))}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Manufacture Date</label>
                  <input
                    type="date"
                    value={manufactureDate}
                    onChange={(e) => setManufactureDate(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date *</label>
                  <input
                    type="date"
                    required
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier / Roaster Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Equator Direct Trade"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Lot Notes</label>
                  <input
                    type="text"
                    placeholder="e.g. Single origin harvest lot A"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 sm:gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm shadow-blue-200 flex items-center justify-center space-x-2 transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingBatch ? 'Update Batch' : 'Save Batch Lot'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
