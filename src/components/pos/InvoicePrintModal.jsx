import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, formatDateTime } from '../../utils/formatters';

export default function InvoicePrintModal({ isOpen, onClose, sale }) {
  const { settings } = useApp();
  const [format, setFormat] = useState(settings.defaultPrintFormat || 'thermal80');

  if (!isOpen || !sale) return null;

  const sym = settings.currencySymbol || '₹';
  const printClass =
    format === 'thermal58'
      ? 'print-thermal-58'
      : format === 'thermal80'
      ? 'print-thermal-80'
      : 'print-a4';

  const renderInvoiceBody = (isPrint = false) => {
    if (format === 'a4') {
      return (
        <div className={`${isPrint ? 'print-a4' : ''} bg-white text-slate-900 p-6 text-xs`}>
          <div className="flex justify-between border-b-2 border-slate-800 pb-4 mb-4">
            <div>
              <h1 className="text-xl font-extrabold uppercase tracking-tight">{settings.storeName}</h1>
              <p className="text-slate-600">{settings.storeAddress}</p>
              <p className="text-slate-600">
                Phone: {settings.storePhone} | GSTIN: <b>{settings.storeGstin || 'N/A'}</b>
              </p>
            </div>
            <div className="text-right">
              <div className="text-base font-bold uppercase text-indigo-700">Tax Invoice</div>
              <div>
                Invoice #: <b>{sale.invoiceNumber}</b>
              </div>
              <div>Date: {formatDateTime(sale.createdAt)}</div>
              <div>Billed By: {sale.cashierName}</div>
            </div>
          </div>

          <div className="mb-4 flex justify-between rounded-lg bg-slate-50 p-3 border border-slate-200">
            <div>
              <span className="font-semibold text-slate-500">Billed To:</span>{' '}
              <b>{sale.customerName}</b>
              {sale.customerPhone && <span> ({sale.customerPhone})</span>}
            </div>
            <div>
              Price Tier: <b className="uppercase">{sale.priceTier}</b>
            </div>
          </div>

          <table className="w-full border-collapse border border-slate-300 mb-4">
            <thead>
              <tr className="bg-slate-100 text-left">
                <th className="border border-slate-300 px-2 py-1.5">#</th>
                <th className="border border-slate-300 px-2 py-1.5">Item Description</th>
                <th className="border border-slate-300 px-2 py-1.5">HSN</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Qty</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Rate</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Disc</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Taxable</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">GST</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {sale.items.map((it, i) => (
                <tr key={i}>
                  <td className="border border-slate-300 px-2 py-1.5">{i + 1}</td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    <div className="font-semibold">{it.name}</div>
                    {it.variantName && it.variantName !== 'Standard' && (
                      <div className="text-[10px] text-slate-500">{it.variantName}</div>
                    )}
                    {it.serialNumbers?.length > 0 && (
                      <div className="text-[10px] font-mono text-slate-600">
                        SN: {it.serialNumbers.join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">{it.hsnCode || '—'}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right">
                    {it.qty} {it.unit}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right">
                    {formatCurrency(it.unitPrice, sym)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right">
                    {formatCurrency(it.discountAmount, sym)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right">
                    {formatCurrency(it.taxableAmount, sym)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right">
                    {it.taxRate}% ({formatCurrency(it.taxAmount, sym)})
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold">
                    {formatCurrency(it.lineTotal, sym)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="grid grid-cols-2 gap-6">
            <div>
              <h4 className="font-bold mb-1">GST Tax Summary</h4>
              <table className="w-full border-collapse border border-slate-300 text-[11px]">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-slate-300 px-2 py-1 text-left">Slab</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Taxable</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">CGST</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">SGST</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(sale.taxBreakdown || {}).map(([rate, vals]) => (
                    <tr key={rate}>
                      <td className="border border-slate-300 px-2 py-1">{rate}%</td>
                      <td className="border border-slate-300 px-2 py-1 text-right">
                        {formatCurrency(vals.taxable, sym)}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-right">
                        {formatCurrency(vals.tax / 2, sym)}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-right">
                        {formatCurrency(vals.tax / 2, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-3">
                <h4 className="font-bold">Payments:</h4>
                {sale.payments.map((p, idx) => (
                  <div key={idx} className="flex justify-between max-w-xs">
                    <span>{p.mode}:</span>
                    <b>{formatCurrency(p.amount, sym)}</b>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-300 p-3 bg-slate-50">
              <div className="flex justify-between">
                <span>Subtotal:</span>
                <span>{formatCurrency(sale.subtotal, sym)}</span>
              </div>
              {sale.cartDiscountAmount > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>Bill Discount:</span>
                  <span>-{formatCurrency(sale.cartDiscountAmount, sym)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Total GST Included/Added:</span>
                <span>{formatCurrency(sale.taxTotal, sym)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-extrabold">
                <span>Grand Total:</span>
                <span>{formatCurrency(sale.grandTotal, sym)}</span>
              </div>
              {sale.changeGiven > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Change Returned:</span>
                  <span>{formatCurrency(sale.changeGiven, sym)}</span>
                </div>
              )}
            </div>
          </div>

          <p className="mt-6 text-center text-[11px] text-slate-500">
            Thank you for shopping with {settings.storeName}! Powered by OmniPOS.
          </p>
        </div>
      );
    }

    // 58mm or 80mm Thermal Receipt
    return (
      <div
        className={`${isPrint ? printClass : format === 'thermal58' ? 'w-[220px]' : 'w-[300px]'} mx-auto bg-white p-3 font-mono text-[11px] text-black border border-slate-200`}
      >
        <div className="text-center border-b border-dashed border-black pb-2 mb-2">
          <div className="text-sm font-bold uppercase">{settings.storeName}</div>
          <div className="text-[10px]">{settings.storeAddress}</div>
          <div className="text-[10px]">Ph: {settings.storePhone}</div>
          {settings.storeGstin && <div className="text-[10px]">GSTIN: {settings.storeGstin}</div>}
        </div>

        <div className="text-[10px] mb-2 border-b border-dashed border-black pb-1.5">
          <div className="flex justify-between">
            <span>Bill: {sale.invoiceNumber}</span>
            <span>{sale.priceTier.toUpperCase()}</span>
          </div>
          <div>{formatDateTime(sale.createdAt)}</div>
          <div>Cust: {sale.customerName}</div>
        </div>

        <div className="border-b border-dashed border-black pb-1.5 mb-2 space-y-1">
          <div className="flex justify-between font-bold text-[10px]">
            <span>ITEM</span>
            <span>AMOUNT</span>
          </div>
          {sale.items.map((it, idx) => (
            <div key={idx}>
              <div className="font-semibold">
                {it.name} {it.variantName && it.variantName !== 'Standard' ? `(${it.variantName})` : ''}
              </div>
              <div className="flex justify-between text-[10px]">
                <span>
                  {it.qty} {it.unit} x {Number(it.unitPrice).toFixed(2)} (T:{it.taxRate}%)
                </span>
                <span>{Number(it.lineTotal).toFixed(2)}</span>
              </div>
              {it.serialNumbers?.length > 0 && (
                <div className="text-[9px]">SN: {it.serialNumbers.join(', ')}</div>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-0.5 text-[11px] border-b border-dashed border-black pb-2 mb-2">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatCurrency(sale.subtotal, sym)}</span>
          </div>
          {sale.cartDiscountAmount > 0 && (
            <div className="flex justify-between">
              <span>Bill Disc</span>
              <span>-{formatCurrency(sale.cartDiscountAmount, sym)}</span>
            </div>
          )}
          <div className="flex justify-between text-[10px]">
            <span>GST Total</span>
            <span>{formatCurrency(sale.taxTotal, sym)}</span>
          </div>
          <div className="flex justify-between font-bold text-sm pt-1">
            <span>TOTAL</span>
            <span>{formatCurrency(sale.grandTotal, sym)}</span>
          </div>
        </div>

        <div className="text-[10px] space-y-0.5 mb-2">
          {sale.payments.map((p, i) => (
            <div key={i} className="flex justify-between">
              <span>Paid ({p.mode})</span>
              <span>{formatCurrency(p.amount, sym)}</span>
            </div>
          ))}
          {sale.changeGiven > 0 && (
            <div className="flex justify-between font-bold">
              <span>Change</span>
              <span>{formatCurrency(sale.changeGiven, sym)}</span>
            </div>
          )}
        </div>

        <div className="text-center text-[10px] pt-1 border-t border-dashed border-black">
          Thank you! Visit Again.
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="animate-backdrop no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
        <div className="animate-modal-pop flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">Invoice Preview — {sale.invoiceNumber}</span>
              <div className="ml-3 inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                {[
                  { id: 'thermal58', label: '58mm Thermal' },
                  { id: 'thermal80', label: '80mm Thermal' },
                  { id: 'a4', label: 'A4 GST Invoice' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => setFormat(opt.id)}
                    className={`rounded-lg px-3 py-1 transition ${
                      format === opt.id ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Printer className="h-4 w-4" /> Print
              </button>
              <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto bg-slate-100 p-6">{renderInvoiceBody(false)}</div>
        </div>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(<div className="print-only">{renderInvoiceBody(true)}</div>, document.body)}
    </>
  );
}
