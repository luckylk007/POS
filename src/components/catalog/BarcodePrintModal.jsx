import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatCurrency } from '../../utils/formatters';
import BarcodeGraphic from '../common/BarcodeGraphic';

export default function BarcodePrintModal({ isOpen, onClose, item }) {
  const { settings } = useApp();
  const [copies, setCopies] = useState(6);
  const [showPrice, setShowPrice] = useState(true);

  if (!isOpen || !item) return null;

  const { product, variant } = item;
  const labels = Array.from({ length: Math.max(1, Math.min(60, Number(copies || 1))) });

  const handlePrint = () => {
    window.print();
  };

  return (
    <>
      <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
        <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Print Custom Barcode Labels</h3>
              <p className="text-xs text-slate-500">
                {product.name} — {variant.variantName} ({variant.barcode})
              </p>
            </div>
            <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span>Label Count:</span>
              <input
                type="number"
                min="1"
                max="60"
                value={copies}
                onChange={(e) => setCopies(Number(e.target.value))}
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm"
              />
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>Show Retail Price ({formatCurrency(variant.retailPrice, settings.currencySymbol)})</span>
            </label>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {labels.map((_, idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-2.5 text-center"
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate max-w-full">
                    {settings.storeName}
                  </p>
                  <p className="text-xs font-bold text-slate-900 truncate max-w-full">
                    {product.name}
                  </p>
                  <p className="text-[10px] text-slate-500 truncate max-w-full">
                    {variant.variantName} • {variant.sku}
                  </p>
                  <BarcodeGraphic value={variant.barcode} height={32} width={1.3} fontSize={10} />
                  {showPrice && (
                    <p className="text-xs font-extrabold text-slate-900">
                      MRP {formatCurrency(variant.retailPrice, settings.currencySymbol)} / {product.baseUnit}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
            <button
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Printer className="h-4 w-4" /> Print Labels
            </button>
          </div>
        </div>
      </div>

      {/* Dedicated print output mounted directly in document.body */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="print-only barcode-label-grid">
            {labels.map((_, idx) => (
              <div key={idx} className="barcode-label-card">
                <div style={{ fontSize: '9px', fontWeight: 700 }}>{settings.storeName}</div>
                <div style={{ fontSize: '10px', fontWeight: 700 }}>{product.name}</div>
                <div style={{ fontSize: '8px' }}>
                  {variant.variantName} ({variant.sku})
                </div>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <BarcodeGraphic value={variant.barcode} height={28} width={1.2} fontSize={9} />
                </div>
                {showPrice && (
                  <div style={{ fontSize: '10px', fontWeight: 800 }}>
                    {formatCurrency(variant.retailPrice, settings.currencySymbol)} / {product.baseUnit}
                  </div>
                )}
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
