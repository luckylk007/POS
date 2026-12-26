import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RotateCcw, Search, X, Printer, Ban, Download } from 'lucide-react';
import { db } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { exportToCsv, formatCurrency, formatDateTime, getTodayDateStr } from '../../utils/formatters';
import { processSaleReturn, voidSale } from '../../services/salesService';
import PinOverrideModal from '../common/PinOverrideModal';

export default function ReturnsModal({ isOpen, onClose, onViewInvoice }) {
  const { activeUser, isAdmin, settings, addToast } = useApp();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'completed' | 'partial_return' | 'returned' | 'voided'
  const [modeFilter, setModeFilter] = useState('all'); // 'all' | 'Cash' | 'UPI' | 'Card' | 'Khata'
  const [dateFilter, setDateFilter] = useState('all'); // 'all' | 'today' | 'this_month'
  const [selectedSaleIds, setSelectedSaleIds] = useState([]);
  const [selectedSale, setSelectedSale] = useState(null);
  const [returnDraft, setReturnDraft] = useState({});
  const [refundMode, setRefundMode] = useState('Cash');
  const [reason, setReason] = useState('Customer Return / Exchange');
  const [processing, setProcessing] = useState(false);
  const [voidTarget, setVoidTarget] = useState(null);
  const [voidPinOpen, setVoidPinOpen] = useState(false);

  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().limit(100).toArray(), [], []);

  const filteredSales = useMemo(() => {
    const q = query.trim().toLowerCase();
    const today = getTodayDateStr();
    const monthPrefix = today.slice(0, 7);

    return sales
      .filter((s) => {
        if (statusFilter !== 'all' && s.status !== statusFilter) return false;
        if (dateFilter === 'today' && !(s.createdAt || '').startsWith(today)) return false;
        if (dateFilter === 'this_month' && !(s.createdAt || '').startsWith(monthPrefix)) return false;
        if (modeFilter !== 'all') {
          const modes = (s.payments || []).map((p) => p.mode);
          if (!modes.includes(modeFilter)) return false;
        }
        if (!q) return true;
        return (
          s.invoiceNumber.toLowerCase().includes(q) ||
          (s.customerName || '').toLowerCase().includes(q) ||
          (s.customerPhone || '').toLowerCase().includes(q)
        );
      })
      .slice(0, q || statusFilter !== 'all' || modeFilter !== 'all' || dateFilter !== 'all' ? 100 : 30);
  }, [sales, query, statusFilter, modeFilter, dateFilter]);

  const handleBulkExportBills = () => {
    const list =
      selectedSaleIds.length > 0
        ? filteredSales.filter((s) => selectedSaleIds.includes(s.id))
        : filteredSales;
    if (list.length === 0) return;
    exportToCsv(
      `OmniPOS_Invoices_${getTodayDateStr()}.csv`,
      ['Invoice #', 'Date', 'Customer', 'Phone', 'Subtotal', 'Tax', 'Grand Total', 'Status'],
      list.map((s) => [
        s.invoiceNumber,
        formatDateTime(s.createdAt),
        s.customerName,
        s.customerPhone || '',
        s.subtotal,
        s.taxTotal,
        s.grandTotal,
        s.status,
      ])
    );
    addToast(`Exported ${list.length} invoice(s) to CSV.`, 'success');
  };

  if (!isOpen) return null;

  const selectSale = (sale) => {
    setSelectedSale(sale);
    const draft = {};
    sale.items.forEach((it, idx) => {
      draft[idx] = {
        qty: 0,
        restock: true,
        serialNumbers: [],
      };
    });
    setReturnDraft(draft);
    setRefundMode(sale.customerId && sale.creditAmount > 0 ? 'KhataAdjust' : 'Cash');
  };

  const handleReturnSubmit = async (e) => {
    e.preventDefault();
    if (!selectedSale) return;
    setProcessing(true);
    try {
      const payload = Object.entries(returnDraft).map(([idx, val]) => ({
        itemIndex: Number(idx),
        qty: Number(val.qty || 0),
        restock: Boolean(val.restock),
        serialNumbers: val.serialNumbers || [],
      }));
      const ret = await processSaleReturn({
        sale: selectedSale,
        returnItems: payload,
        refundMode,
        reason,
        user: activeUser,
        settings,
      });
      addToast(
        `Return ${ret.returnNumber} processed (${formatCurrency(ret.totalRefund, settings.currencySymbol)} via ${refundMode}).`,
        'success'
      );
      setSelectedSale(null);
      onClose();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="animate-modal-pop flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <RotateCcw className="h-5 w-5 text-indigo-600" />
            <span>Invoices, Returns & Exchanges</span>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {!selectedSale ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Lookup invoice by Bill # or Customer Phone / Name..."
                    className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs sm:text-sm focus:border-indigo-500 focus:outline-none"
                    autoFocus
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="all">All Status</option>
                  <option value="completed">Completed</option>
                  <option value="partial_return">Partial Return</option>
                  <option value="returned">Returned</option>
                  <option value="voided">Voided</option>
                </select>
                <select
                  value={modeFilter}
                  onChange={(e) => setModeFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="all">All Modes</option>
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Khata">Khata</option>
                </select>
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="all">All Dates</option>
                  <option value="today">Today</option>
                  <option value="this_month">This Month</option>
                </select>
                <button
                  type="button"
                  onClick={handleBulkExportBills}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  {selectedSaleIds.length > 0 ? `CSV (${selectedSaleIds.length})` : 'Export CSV'}
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 w-9">
                        <input
                          type="checkbox"
                          checked={filteredSales.length > 0 && filteredSales.every((s) => selectedSaleIds.includes(s.id))}
                          onChange={() => {
                            const all = filteredSales.length > 0 && filteredSales.every((s) => selectedSaleIds.includes(s.id));
                            setSelectedSaleIds(all ? [] : filteredSales.map((s) => s.id));
                          }}
                          className="h-4 w-4 rounded"
                        />
                      </th>
                      <th className="px-3 py-2.5">Invoice #</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Customer</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSales.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={selectedSaleIds.includes(s.id)}
                            onChange={() =>
                              setSelectedSaleIds((prev) =>
                                prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]
                              )
                            }
                            className="h-4 w-4 rounded"
                          />
                        </td>
                        <td className="px-3 py-2.5 font-mono font-bold text-slate-800">
                          {s.invoiceNumber}
                        </td>
                        <td className="px-3 py-2.5 text-slate-500">{formatDateTime(s.createdAt)}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{s.customerName}</div>
                          {s.customerPhone && (
                            <div className="text-[11px] text-slate-400">{s.customerPhone}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold">
                          {formatCurrency(s.grandTotal, settings.currencySymbol)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              s.status === 'completed'
                                ? 'bg-emerald-50 text-emerald-700'
                                : s.status === 'partial_return'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {s.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right space-x-2">
                          <button
                            onClick={() => {
                              onClose();
                              onViewInvoice(s);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="h-3.5 w-3.5" /> Print
                          </button>
                          {s.status !== 'returned' && s.status !== 'voided' && (
                            <button
                              onClick={() => selectSale(s)}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              Return
                            </button>
                          )}
                          {s.status === 'completed' && (
                            <button
                              onClick={async () => {
                                const runVoid = async () => {
                                  const voidReason = window.prompt(
                                    `Enter reason to void invoice ${s.invoiceNumber}:`,
                                    'Cancelled / Wrong Entry'
                                  );
                                  if (!voidReason) return;
                                  try {
                                    await voidSale({ sale: s, reason: voidReason, user: activeUser });
                                    addToast(`Invoice ${s.invoiceNumber} voided & stock restored.`, 'info');
                                  } catch (err) {
                                    addToast(err.message, 'error');
                                  }
                                };
                                if (!isAdmin) {
                                  setVoidTarget(() => runVoid);
                                  setVoidPinOpen(true);
                                } else {
                                  await runVoid();
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <Ban className="h-3 w-3" /> Void
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredSales.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                          No matching invoices found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <form onSubmit={handleReturnSubmit} className="space-y-4">
              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs">
                <div>
                  <span className="font-bold text-slate-900">{selectedSale.invoiceNumber}</span> •{' '}
                  {selectedSale.customerName} ({formatDateTime(selectedSale.createdAt)})
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSale(null)}
                  className="font-semibold text-indigo-600 hover:underline"
                >
                  ← Back to Invoices
                </button>
              </div>

              <div className="space-y-2">
                {selectedSale.items.map((it, idx) => {
                  const maxReturn = Math.max(0, Number(it.qty) - Number(it.returnedQty || 0));
                  const draft = returnDraft[idx] || { qty: 0, restock: true, serialNumbers: [] };
                  return (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">
                          {it.name} ({it.variantName})
                        </div>
                        <div className="text-slate-500">
                          Sold: {it.qty} {it.unit} • Already Returned: {it.returnedQty || 0} •
                          Returnable: <b>{maxReturn}</b>
                        </div>
                        {it.serialNumbers?.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            {it.serialNumbers.map((sn) => (
                              <label key={sn} className="inline-flex items-center gap-1 font-mono text-[11px]">
                                <input
                                  type="checkbox"
                                  checked={draft.serialNumbers.includes(sn)}
                                  onChange={(e) => {
                                    const nextSerials = e.target.checked
                                      ? [...draft.serialNumbers, sn]
                                      : draft.serialNumbers.filter((x) => x !== sn);
                                    setReturnDraft((prev) => ({
                                      ...prev,
                                      [idx]: {
                                        ...draft,
                                        serialNumbers: nextSerials,
                                        qty: nextSerials.length,
                                      },
                                    }));
                                  }}
                                />
                                <span>{sn}</span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-1.5 text-slate-700">
                          <input
                            type="checkbox"
                            checked={draft.restock}
                            onChange={(e) =>
                              setReturnDraft((prev) => ({
                                ...prev,
                                [idx]: { ...draft, restock: e.target.checked },
                              }))
                            }
                          />
                          <span>Auto-Restock</span>
                        </label>
                        <div className="flex items-center gap-1">
                          <span>Qty:</span>
                          <input
                            type="number"
                            min="0"
                            max={maxReturn}
                            step="0.001"
                            disabled={maxReturn <= 0 || it.serialNumbers?.length > 0}
                            value={draft.qty}
                            onChange={(e) =>
                              setReturnDraft((prev) => ({
                                ...prev,
                                [idx]: { ...draft, qty: Number(e.target.value) },
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right font-semibold"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Refund / Credit Mode
                  </label>
                  <select
                    value={refundMode}
                    onChange={(e) => setRefundMode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Cash">Cash Refund (Deducts from EOD Drawer)</option>
                    <option value="UPI">UPI / Bank Refund</option>
                    {selectedSale.customerId && (
                      <option value="StoreCredit">Issue Store Credit (To Customer Wallet)</option>
                    )}
                    {selectedSale.customerId && (
                      <option value="KhataAdjust">Adjust Customer Khata Balance</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Return Reason
                  </label>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedSale(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processing}
                  className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {processing ? 'Processing...' : 'Confirm Return & Refund'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
      <PinOverrideModal
        isOpen={voidPinOpen}
        title="Admin Password Required to Void Bill"
        message="Cashiers cannot void completed invoices. Enter Admin password to approve."
        onCancel={() => {
          setVoidPinOpen(false);
          setVoidTarget(null);
        }}
        onSuccess={() => {
          const fn = voidTarget;
          setVoidPinOpen(false);
          setVoidTarget(null);
          fn?.();
        }}
      />
    </div>
  );
}
