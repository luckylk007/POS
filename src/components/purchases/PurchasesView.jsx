import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Truck, Plus, AlertTriangle, Trash2, CheckCircle2, Search, Download } from 'lucide-react';
import { db, generateId } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { exportToCsv, formatCurrency, formatDateTime, getTodayDateStr } from '../../utils/formatters';
import { round2 } from '../../utils/posCalculations';
import { receivePurchaseOrder } from '../../services/inventoryService';

export default function PurchasesView() {
  const { activeUser, settings, addToast } = useApp();
  const [tab, setTab] = useState('new'); // 'new' | 'history'

  const [supplierId, setSupplierId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [poItems, setPoItems] = useState([]);
  const [saving, setSaving] = useState(false);

  // History filters & bulk actions
  const [poSearch, setPoSearch] = useState('');
  const [poSupplierFilter, setPoSupplierFilter] = useState('ALL');
  const [poStatusFilter, setPoStatusFilter] = useState('all'); // 'all' | 'due' | 'paid'
  const [poDateFilter, setPoDateFilter] = useState('all'); // 'all' | 'today' | 'this_month'
  const [selectedPoIds, setSelectedPoIds] = useState([]);

  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const variants = useLiveQuery(() => db.variants.toArray(), [], []);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], []);
  const purchases = useLiveQuery(
    () => db.purchases.orderBy('createdAt').reverse().limit(100).toArray(),
    [],
    []
  );

  const productMap = useMemo(() => {
    const m = new Map();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const lowStockVariants = useMemo(() => {
    return variants.filter((v) => {
      const p = productMap.get(v.productId);
      const threshold = Number(v.minStockThreshold ?? p?.minStockThreshold ?? 5);
      return Number(v.stock) <= threshold;
    });
  }, [variants, productMap]);

  const filteredPurchases = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    const today = getTodayDateStr();
    const monthPrefix = today.slice(0, 7);
    return purchases.filter((po) => {
      if (poSupplierFilter !== 'ALL' && (po.supplierName || '') !== poSupplierFilter) return false;
      if (poStatusFilter === 'due' && Number(po.balanceDue || 0) <= 0) return false;
      if (poStatusFilter === 'paid' && Number(po.balanceDue || 0) > 0) return false;
      if (poDateFilter === 'today' && !(po.createdAt || '').startsWith(today)) return false;
      if (poDateFilter === 'this_month' && !(po.createdAt || '').startsWith(monthPrefix)) return false;
      if (!q) return true;
      return (
        (po.poNumber || '').toLowerCase().includes(q) ||
        (po.supplierName || '').toLowerCase().includes(q) ||
        (po.invoiceRef || '').toLowerCase().includes(q)
      );
    });
  }, [purchases, poSearch, poSupplierFilter, poStatusFilter, poDateFilter]);

  const handleBulkExportPos = () => {
    const list =
      selectedPoIds.length > 0
        ? filteredPurchases.filter((p) => selectedPoIds.includes(p.id))
        : filteredPurchases;
    if (list.length === 0) return;
    exportToCsv(
      `OmniPOS_Purchases_${getTodayDateStr()}.csv`,
      ['PO Number', 'Date', 'Supplier', 'Invoice Ref', 'Total', 'Paid', 'Balance Due'],
      list.map((p) => [
        p.poNumber,
        formatDateTime(p.createdAt),
        p.supplierName,
        p.invoiceRef || '',
        p.totalAmount,
        p.paidAmount,
        p.balanceDue,
      ])
    );
    addToast(`Exported ${list.length} PO(s) to CSV.`, 'success');
  };

  const handleBulkMarkPaid = async () => {
    const dueList = filteredPurchases.filter(
      (p) => selectedPoIds.includes(p.id) && Number(p.balanceDue || 0) > 0
    );
    if (dueList.length === 0) {
      addToast('No unpaid POs in your selection.', 'info');
      return;
    }
    const now = new Date().toISOString();
    await db.transaction('rw', [db.purchases, db.suppliers, db.khataLedger], async () => {
      for (const po of dueList) {
        const due = round2(Number(po.balanceDue || 0));
        await db.purchases.update(po.id, {
          paidAmount: round2(Number(po.paidAmount || 0) + due),
          balanceDue: 0,
        });
        if (po.supplierId) {
          const sup = await db.suppliers.get(po.supplierId);
          if (sup) {
            const nextBal = round2(Number(sup.payableBalance || 0) - due);
            await db.suppliers.update(sup.id, { payableBalance: nextBal, updatedAt: now });
            await db.khataLedger.put({
              id: generateId('kht'),
              partyType: 'supplier',
              partyId: sup.id,
              partyName: sup.name,
              type: 'payment_made',
              amount: due,
              balanceAfter: nextBal,
              paymentMode: 'Cash',
              referenceId: po.id,
              referenceNumber: po.poNumber,
              notes: `Bulk PO Settlement (${po.poNumber})`,
              createdAt: now,
              createdBy: activeUser?.name || 'Admin',
            });
          }
        }
      }
    });
    setSelectedPoIds([]);
    addToast(`Marked ${dueList.length} PO(s) fully paid.`, 'success');
  };

  const handleBulkDeletePos = async () => {
    if (selectedPoIds.length === 0) return;
    if (!window.confirm(`Delete ${selectedPoIds.length} selected purchase record(s)?`)) return;
    await db.purchases.bulkDelete(selectedPoIds);
    setSelectedPoIds([]);
    addToast(`Deleted ${selectedPoIds.length} purchase record(s).`, 'info');
  };

  const addVariantToPo = (variantId) => {
    const v = variants.find((x) => x.id === variantId);
    if (!v) return;
    const p = productMap.get(v.productId);
    if (!p) return;

    const defaultPurchUnit =
      (p.uomConversions || []).find((u) => u.isDefaultPurchase) ||
      (p.uomConversions || [])[0] || { unit: p.baseUnit, factor: 1 };

    const costPerUnit = round2(Number(v.costPrice || 0) * Number(defaultPurchUnit.factor || 1));

    setPoItems((prev) => [
      ...prev,
      {
        productId: p.id,
        variantId: v.id,
        name: p.name,
        variantName: v.variantName,
        baseUnit: p.baseUnit,
        uomConversions: p.uomConversions?.length
          ? p.uomConversions
          : [{ unit: p.baseUnit, factor: 1 }],
        qty: 1,
        unit: defaultPurchUnit.unit,
        uomFactor: defaultPurchUnit.factor,
        costPricePerUnit: costPerUnit,
        lineTotal: costPerUnit,
        trackBatchExpiry: Boolean(p.trackBatchExpiry),
        trackSerial: Boolean(p.trackSerial),
        batchNumber: '',
        expiryDate: '',
        serialsRaw: '',
      },
    ]);
  };

  const loadLowStockIntoPo = () => {
    if (lowStockVariants.length === 0) {
      addToast('No low-stock items right now!', 'info');
      return;
    }
    for (const v of lowStockVariants) {
      if (!poItems.some((it) => it.variantId === v.id)) {
        addVariantToPo(v.id);
      }
    }
    addToast(`Added ${lowStockVariants.length} low-stock item(s) to PO.`, 'success');
  };

  const totalAmount = round2(poItems.reduce((s, it) => s + Number(it.lineTotal || 0), 0));
  const sym = settings.currencySymbol || '₹';

  const handleReceivePo = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const sup = suppliers.find((s) => s.id === supplierId);
      const preparedItems = poItems.map((it) => ({
        ...it,
        baseQtyAdded: round2(Number(it.qty) * Number(it.uomFactor || 1)),
        serialNumbers: it.trackSerial
          ? (it.serialsRaw || '')
              .split(/[\n,]+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
      }));

      const po = await receivePurchaseOrder({
        supplierId: sup?.id || '',
        supplierName: sup?.name || 'Direct / Cash Supplier',
        invoiceRef,
        items: preparedItems,
        paidAmount: paidAmount === '' ? totalAmount : Number(paidAmount),
        paymentMode,
        poPrefix: settings.poPrefix || 'PO',
        user: activeUser,
      });

      addToast(`Purchase ${po.poNumber} received and stock updated!`, 'success');
      setPoItems([]);
      setInvoiceRef('');
      setPaidAmount('');
      setTab('history');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab('new')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
              tab === 'new' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <Plus className="h-4 w-4" /> New Purchase Inward / PO
          </button>
          <button
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
              tab === 'history' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <Truck className="h-4 w-4" /> Purchase History ({purchases.length})
          </button>
        </div>

        {tab === 'new' && (
          <button
            type="button"
            onClick={loadLowStockIntoPo}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
          >
            <AlertTriangle className="h-4 w-4" /> Auto-Fill Low Stock ({lowStockVariants.length})
          </button>
        )}
      </div>

      {tab === 'new' ? (
        <form onSubmit={handleReceivePo} className="flex flex-1 flex-col gap-3 sm:gap-4 overflow-y-auto lg:overflow-hidden">
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Direct / Cash Purchase</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Supplier Invoice #
              </label>
              <input
                type="text"
                value={invoiceRef}
                onChange={(e) => setInvoiceRef(e.target.value)}
                placeholder="e.g., SUP-2026-881"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Add Product / Variant to Inward
              </label>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) addVariantToPo(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">-- Select product variant to add --</option>
                {variants.map((v) => {
                  const p = productMap.get(v.productId);
                  return (
                    <option key={v.id} value={v.id}>
                      {p?.name} ({v.variantName}) — Stock: {v.stock} {p?.baseUnit}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="lg:flex-1 lg:overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
            {poItems.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Select products above or click "Auto-Fill Low Stock" to build a Purchase Order.
              </div>
            ) : (
              poItems.map((it, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-900">{it.name}</span>{' '}
                      <span className="text-slate-500">({it.variantName})</span>
                      <span className="ml-2 rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        Adds +{round2(Number(it.qty) * Number(it.uomFactor || 1))} {it.baseUnit}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPoItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-500 hover:text-rose-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold">Qty</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={it.qty}
                        onChange={(e) => {
                          const qty = Number(e.target.value);
                          setPoItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    qty,
                                    lineTotal: round2(qty * Number(row.costPricePerUnit)),
                                  }
                                : row
                            )
                          );
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold">Purchase Unit</label>
                      <select
                        value={it.unit}
                        onChange={(e) => {
                          const conv = it.uomConversions.find((u) => u.unit === e.target.value);
                          if (!conv) return;
                          setPoItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, unit: conv.unit, uomFactor: conv.factor }
                                : row
                            )
                          );
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        {it.uomConversions.map((u) => (
                          <option key={u.unit} value={u.unit}>
                            {u.unit} ({u.factor} {it.baseUnit})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold">
                        Cost / {it.unit} ({sym})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={it.costPricePerUnit}
                        onChange={(e) => {
                          const cost = Number(e.target.value);
                          setPoItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    costPricePerUnit: cost,
                                    lineTotal: round2(Number(row.qty) * cost),
                                  }
                                : row
                            )
                          );
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold">Line Total</label>
                      <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 font-bold">
                        {formatCurrency(it.lineTotal, sym)}
                      </div>
                    </div>
                  </div>

                  {it.trackBatchExpiry && (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold">Batch Number</label>
                        <input
                          type="text"
                          value={it.batchNumber}
                          onChange={(e) =>
                            setPoItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, batchNumber: e.target.value } : row
                              )
                            )
                          }
                          placeholder="e.g., B-2026-01"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold">Expiry Date</label>
                        <input
                          type="date"
                          value={it.expiryDate}
                          onChange={(e) =>
                            setPoItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, expiryDate: e.target.value } : row
                              )
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                      </div>
                    </div>
                  )}

                  {it.trackSerial && (
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold">
                        Serial / IMEI Numbers (comma or newline separated)
                      </label>
                      <textarea
                        rows={2}
                        value={it.serialsRaw}
                        onChange={(e) =>
                          setPoItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, serialsRaw: e.target.value } : row
                            )
                          )
                        }
                        placeholder="SN-1001, SN-1002"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                      />
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-slate-500">PO Total:</span>{' '}
                <b className="text-base text-slate-900">{formatCurrency(totalAmount, sym)}</b>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Paid Now ({sym}):</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={totalAmount}
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  placeholder={String(totalAmount)}
                  className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-bold"
                />
              </div>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI / Bank</option>
                <option value="Credit">Supplier Credit</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={saving || poItems.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving ? 'Receiving...' : 'Receive Stock & Save PO'}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-1 flex-col gap-3 overflow-hidden">
          {/* Purchase History Filters & Bulk Action Bar */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-xs">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={poSearch}
                  onChange={(e) => setPoSearch(e.target.value)}
                  placeholder="Search PO #, supplier, ref..."
                  className="w-full rounded-xl border border-slate-300 py-1.5 pl-8 pr-3"
                />
              </div>
              <select
                value={poSupplierFilter}
                onChange={(e) => setPoSupplierFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 font-semibold"
              >
                <option value="ALL">All Suppliers</option>
                {Array.from(new Set(purchases.map((p) => p.supplierName).filter(Boolean))).map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                value={poStatusFilter}
                onChange={(e) => setPoStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 font-semibold"
              >
                <option value="all">All Status</option>
                <option value="due">Balance Due</option>
                <option value="paid">Fully Paid</option>
              </select>
              <select
                value={poDateFilter}
                onChange={(e) => setPoDateFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 font-semibold"
              >
                <option value="all">All Dates</option>
                <option value="today">Today</option>
                <option value="this_month">This Month</option>
              </select>
              <button
                type="button"
                onClick={handleBulkExportPos}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>

            {selectedPoIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs">
                <span className="font-bold text-indigo-950">{selectedPoIds.length} PO(s) selected</span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleBulkMarkPaid}
                    className="rounded-lg bg-emerald-600 px-3 py-1 font-bold text-white"
                  >
                    Mark Balance Paid
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkExportPos}
                    className="rounded-lg bg-slate-900 px-3 py-1 font-bold text-white"
                  >
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkDeletePos}
                    className="rounded-lg bg-rose-600 px-3 py-1 font-bold text-white"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPoIds([])}
                    className="px-2 py-1 font-semibold text-slate-600"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
            {/* Mobile Cards (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredPurchases.map((po) => (
                <div key={po.id} className="flex items-start gap-2.5 p-3.5 text-xs">
                  <input
                    type="checkbox"
                    checked={selectedPoIds.includes(po.id)}
                    onChange={() =>
                      setSelectedPoIds((prev) =>
                        prev.includes(po.id) ? prev.filter((x) => x !== po.id) : [...prev, po.id]
                      )
                    }
                    className="mt-1 h-4 w-4 rounded shrink-0"
                  />
                  <div className="flex-1 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-900">{po.poNumber}</span>
                      <span className="text-[11px] text-slate-500">{formatDateTime(po.createdAt)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">{po.supplierName}</span>
                      <span className="text-slate-500">{po.items?.length || 0} line(s)</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span>Total: <b>{formatCurrency(po.totalAmount, sym)}</b></span>
                      <span className="text-emerald-700">Paid: <b>{formatCurrency(po.paidAmount, sym)}</b></span>
                      <span className="font-bold text-rose-600">Due: {formatCurrency(po.balanceDue, sym)}</span>
                    </div>
                  </div>
                </div>
              ))}
              {filteredPurchases.length === 0 && (
                <div className="px-4 py-12 text-center text-slate-400">
                  No matching purchase orders found.
                </div>
              )}
            </div>

            <table className="hidden md:table w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 font-semibold uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      checked={filteredPurchases.length > 0 && filteredPurchases.every((p) => selectedPoIds.includes(p.id))}
                      onChange={() => {
                        const all = filteredPurchases.length > 0 && filteredPurchases.every((p) => selectedPoIds.includes(p.id));
                        setSelectedPoIds(all ? [] : filteredPurchases.map((p) => p.id));
                      }}
                      className="h-4 w-4 rounded"
                    />
                  </th>
                  <th className="px-4 py-3">PO Number</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPurchases.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedPoIds.includes(po.id)}
                        onChange={() =>
                          setSelectedPoIds((prev) =>
                            prev.includes(po.id) ? prev.filter((x) => x !== po.id) : [...prev, po.id]
                          )
                        }
                        className="h-4 w-4 rounded"
                      />
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">{po.poNumber}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(po.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{po.supplierName}</div>
                      {po.invoiceRef && <div className="text-slate-400">Ref: {po.invoiceRef}</div>}
                    </td>
                    <td className="px-4 py-3">{po.items?.length || 0} line(s)</td>
                    <td className="px-4 py-3 text-right font-bold">
                      {formatCurrency(po.totalAmount, sym)}
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-700">
                      {formatCurrency(po.paidAmount, sym)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-rose-600">
                      {formatCurrency(po.balanceDue, sym)}
                    </td>
                  </tr>
                ))}
                {filteredPurchases.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                      No matching purchase orders found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
