import React, { useState, useEffect } from 'react';
import { X, ClipboardCheck } from 'lucide-react';
import { db } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { recordStockAdjustment } from '../../services/inventoryService';

const REASON_CODES = ['Damaged', 'Expired', 'Lost / Theft', 'Physical Count', 'Opening Stock', 'Other'];

export default function StockAdjustmentModal({ isOpen, onClose, item }) {
  const { activeUser, addToast } = useApp();
  const [adjustmentType, setAdjustmentType] = useState('subtract');
  const [quantity, setQuantity] = useState(1);
  const [reasonCode, setReasonCode] = useState('Damaged');
  const [notes, setNotes] = useState('');
  const [batchId, setBatchId] = useState('');
  const [batches, setBatches] = useState([]);
  const [serialsText, setSerialsText] = useState('');
  const [inStockSerials, setInStockSerials] = useState([]);
  const [selectedSerials, setSelectedSerials] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !item) return;
    setAdjustmentType('subtract');
    setQuantity(1);
    setReasonCode('Damaged');
    setNotes('');
    setBatchId('');
    setSerialsText('');
    setSelectedSerials([]);

    if (item.product.trackBatchExpiry) {
      db.batches.where('variantId').equals(item.variant.id).toArray().then(setBatches);
    } else {
      setBatches([]);
    }

    if (item.product.trackSerial) {
      db.serials
        .where('variantId')
        .equals(item.variant.id)
        .filter((s) => s.status === 'in_stock')
        .toArray()
        .then(setInStockSerials);
    } else {
      setInStockSerials([]);
    }
  }, [isOpen, item]);

  if (!isOpen || !item) return null;

  const { product, variant } = item;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const serialNumbers = product.trackSerial
        ? adjustmentType === 'add'
          ? serialsText
              .split(/[\n,]+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : selectedSerials
        : [];

      const finalQty =
        product.trackSerial && serialNumbers.length > 0 ? serialNumbers.length : Number(quantity);

      await recordStockAdjustment({
        productId: product.id,
        variantId: variant.id,
        productName: product.name,
        variantName: variant.variantName,
        adjustmentType,
        quantity: finalQty,
        reasonCode,
        notes,
        batchId,
        serialNumbers,
        user: activeUser,
      });

      addToast('Stock adjustment logged successfully.', 'success');
      onClose();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <ClipboardCheck className="h-5 w-5 text-indigo-600" />
            <span>Stock Adjustment & Audit Log</span>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-4 rounded-xl bg-slate-50 p-3 text-xs">
          <p className="font-bold text-slate-900">
            {product.name} — {variant.variantName}
          </p>
          <p className="text-slate-500">
            SKU: {variant.sku} • Current Stock:{' '}
            <span className="font-semibold text-slate-800">
              {variant.stock} {product.baseUnit}
            </span>
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Action</label>
              <select
                value={adjustmentType}
                onChange={(e) => setAdjustmentType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="subtract">Deduct / Remove Stock (-)</option>
                <option value="add">Add / Found Stock (+)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Mandatory Reason Code *
              </label>
              <select
                required
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {REASON_CODES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!product.trackSerial && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Quantity ({product.baseUnit}) *
              </label>
              <input
                type="number"
                step="0.001"
                min="0.001"
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {product.trackBatchExpiry && batches.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Batch (Optional)
              </label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">-- General Stock (No specific batch) --</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchNumber} (Qty: {b.quantity}, Exp: {b.expiryDate || 'N/A'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {product.trackSerial && adjustmentType === 'add' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Serial / IMEI Numbers to Add (one per line or comma-separated)
              </label>
              <textarea
                rows={3}
                value={serialsText}
                onChange={(e) => setSerialsText(e.target.value)}
                placeholder="SN-001, SN-002"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
          )}

          {product.trackSerial && adjustmentType === 'subtract' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Select Serials to Remove ({selectedSerials.length} selected)
              </label>
              <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 p-2 space-y-1">
                {inStockSerials.length === 0 ? (
                  <p className="text-xs text-slate-400">No in-stock serials available.</p>
                ) : (
                  inStockSerials.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-xs font-mono">
                      <input
                        type="checkbox"
                        checked={selectedSerials.includes(s.serialNumber)}
                        onChange={(e) => {
                          setSelectedSerials((prev) =>
                            e.target.checked
                              ? [...prev, s.serialNumber]
                              : prev.filter((x) => x !== s.serialNumber)
                          );
                        }}
                      />
                      <span>{s.serialNumber}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Audit Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Explain discrepancy, damage details, or count reference"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Logging...' : 'Save Adjustment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
