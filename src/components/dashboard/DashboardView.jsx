import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ShoppingBag,
  Package,
  Truck,
  BookOpen,
  IndianRupee,
  Calculator,
  AlertTriangle,
  Clock,
  Cloud,
  Printer,
  ArrowRight,
  TrendingUp,
  CheckCircle2,
} from 'lucide-react';
import { db } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { daysUntil, formatCurrency, formatDateTime, getTodayDateStr } from '../../utils/formatters';
import { round2 } from '../../utils/posCalculations';
import InvoicePrintModal from '../pos/InvoicePrintModal';

export default function DashboardView() {
  const { settings, activeUser, setActiveTab } = useApp();
  const [previewSale, setPreviewSale] = useState(null);

  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const variants = useLiveQuery(() => db.variants.toArray(), [], []);
  const batches = useLiveQuery(() => db.batches.toArray(), [], []);
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [], []);
  const customers = useLiveQuery(() => db.customers.toArray(), [], []);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], []);
  const eodRegisters = useLiveQuery(() => db.eodRegisters.toArray(), [], []);

  const sym = settings.currencySymbol || '₹';
  const today = getTodayDateStr();

  const productMap = useMemo(() => {
    const m = new Map();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const todayStats = useMemo(() => {
    const todaySales = sales.filter((s) => (s.createdAt || '').slice(0, 10) === today);
    const revenue = round2(todaySales.reduce((acc, s) => acc + Number(s.grandTotal || 0), 0));
    let cashCollected = 0;
    for (const s of todaySales) {
      const cash = (s.payments || [])
        .filter((p) => p.mode === 'Cash')
        .reduce((a, p) => a + Number(p.amount || 0), 0);
      cashCollected += Math.max(0, cash - Number(s.changeGiven || 0));
    }
    return {
      count: todaySales.length,
      revenue,
      cashCollected: round2(cashCollected),
    };
  }, [sales, today]);

  const todayRegister = useMemo(
    () => eodRegisters.find((r) => r.date === today) || null,
    [eodRegisters, today]
  );

  const khataSummary = useMemo(() => {
    const receivable = round2(customers.reduce((s, c) => s + Number(c.creditBalance || 0), 0));
    const payable = round2(suppliers.reduce((s, sup) => s + Number(sup.payableBalance || 0), 0));
    return { receivable, payable };
  }, [customers, suppliers]);

  const lowStockItems = useMemo(() => {
    return variants
      .map((v) => {
        const p = productMap.get(v.productId);
        const threshold = Number(v.minStockThreshold ?? p?.minStockThreshold ?? 5);
        return { product: p, variant: v, threshold };
      })
      .filter((r) => r.product && Number(r.variant.stock) <= r.threshold);
  }, [variants, productMap]);

  const expiringBatches = useMemo(() => {
    return batches.filter((b) => {
      if (Number(b.quantity) <= 0 || !b.expiryDate) return false;
      const d = daysUntil(b.expiryDate);
      return d !== null && d <= 30;
    });
  }, [batches]);

  // Last 7 days bar chart data
  const last7Days = useMemo(() => {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { weekday: 'short' });
      const total = round2(
        sales
          .filter((s) => (s.createdAt || '').slice(0, 10) === dateStr)
          .reduce((acc, s) => acc + Number(s.grandTotal || 0), 0)
      );
      days.push({ dateStr, label, total });
    }
    const maxVal = Math.max(1, ...days.map((x) => x.total));
    const weekTotal = round2(days.reduce((acc, x) => acc + x.total, 0));
    return { days, maxVal, weekTotal };
  }, [sales]);

  const recentSales = sales.slice(0, 6);

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto pr-1">
      {/* Welcome & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Welcome back, {activeUser?.name || 'Operator'}
          </h2>
          <p className="text-xs text-slate-500">
            {settings.storeName} • {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setActiveTab('pos')}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 transition"
          >
            <ShoppingBag className="h-4 w-4" /> New Bill (POS)
          </button>
          <button
            onClick={() => setActiveTab('inventory')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            <Package className="h-4 w-4 text-indigo-600" /> Catalog & Stock
          </button>
          <button
            onClick={() => setActiveTab('purchases')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            <Truck className="h-4 w-4 text-emerald-600" /> Stock Inward
          </button>
          <button
            onClick={() => setActiveTab('khata')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            <BookOpen className="h-4 w-4 text-amber-600" /> Khata Ledger
          </button>
        </div>
      </div>

      {/* 4 Key Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Today's Sales</span>
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <IndianRupee className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900">
            {formatCurrency(todayStats.revenue, sym)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {todayStats.count} invoice(s) today • Cash: {formatCurrency(todayStats.cashCollected, sym)}
          </div>
        </div>

        <button
          onClick={() => setActiveTab('eod')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Cash Register (EOD)</span>
            <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
              <Calculator className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-extrabold text-slate-900">
            {todayRegister
              ? todayRegister.status === 'open'
                ? 'Drawer Open'
                : 'Closed & Tallied'
              : 'Not Opened Yet'}
          </div>
          <div className="mt-1 text-xs text-indigo-600 font-medium">
            {todayRegister
              ? `Opening Float: ${formatCurrency(todayRegister.openingCash, sym)}`
              : 'Click to open today’s cash drawer →'}
          </div>
        </button>

        <button
          onClick={() => setActiveTab('khata')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Khata Balances</span>
            <div className="rounded-xl bg-amber-50 p-2 text-amber-600">
              <BookOpen className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-rose-600">
            {formatCurrency(khataSummary.receivable, sym)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Receivable (Udhaar) • Supplier Due: {formatCurrency(khataSummary.payable, sym)}
          </div>
        </button>

        <button
          onClick={() => setActiveTab('inventory')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Catalog & Alerts</span>
            <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900">
            {variants.length} <span className="text-sm font-semibold text-slate-500">SKUs</span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs">
            <span className={lowStockItems.length > 0 ? 'font-bold text-rose-600' : 'text-slate-500'}>
              {lowStockItems.length} Low Stock
            </span>
            <span className="text-slate-300">•</span>
            <span className={expiringBatches.length > 0 ? 'font-bold text-amber-600' : 'text-slate-500'}>
              {expiringBatches.length} Expiring
            </span>
          </div>
        </button>
      </div>

      {/* Middle Row: 7-Day Sales Trend & Backup Status */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Last 7 Days Sales</h3>
            </div>
            <span className="text-xs font-bold text-indigo-700">
              7-Day Total: {formatCurrency(last7Days.weekTotal, sym)}
            </span>
          </div>
          <div className="grid grid-cols-7 gap-2 items-end h-36 pt-4">
            {last7Days.days.map((d) => {
              const pct = Math.max(6, Math.round((d.total / last7Days.maxVal) * 100));
              return (
                <div key={d.dateStr} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <div className="text-[10px] font-semibold text-slate-500 truncate max-w-full">
                    {d.total > 0 ? formatCurrency(d.total, sym).replace('.00', '') : '—'}
                  </div>
                  <div className="w-full max-w-[40px] flex-1 flex items-end">
                    <div
                      style={{ height: `${d.total > 0 ? pct : 6}%` }}
                      className={`w-full rounded-t-lg transition-all duration-500 ease-out ${
                        d.dateStr === today
                          ? 'bg-indigo-600'
                          : d.total > 0
                          ? 'bg-indigo-200 hover:bg-indigo-400'
                          : 'bg-slate-100'
                      }`}
                    />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-600">{d.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Backup Health Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <Cloud className="h-4 w-4 text-sky-600" />
                <span>Backup & Sync Status</span>
              </div>
              <CheckCircle2
                className={`h-4 w-4 ${
                  settings.lastDriveBackupAt || settings.lastLocalBackupDate
                    ? 'text-emerald-600'
                    : 'text-slate-300'
                }`}
              />
            </div>

            <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Local Auto-Backup:</span>
                <b className={settings.dailyLocalBackupEnabled ? 'text-emerald-700' : 'text-slate-600'}>
                  {settings.dailyLocalBackupEnabled ? 'ON' : 'OFF'}
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Last Local File:</span>
                <b className="text-slate-800">{settings.lastLocalBackupDate || 'Never'}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Google Drive Sync:</span>
                <b className={settings.googleDriveAutoBackupEnabled ? 'text-sky-700' : 'text-slate-600'}>
                  {settings.googleDriveAutoBackupEnabled ? 'Auto (24h)' : 'Manual'}
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Last Cloud Sync:</span>
                <b className="text-slate-800">
                  {settings.lastDriveBackupAt ? formatDateTime(settings.lastDriveBackupAt) : 'Not synced'}
                </b>
              </div>
            </div>
          </div>

          <button
            onClick={() => setActiveTab('settings')}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
          >
            Open Backup & Sync Center <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom Row: Recent Bills & Stock Alerts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Recent Invoices</h3>
            <button
              onClick={() => setActiveTab('reports')}
              className="text-xs font-semibold text-indigo-600 hover:underline"
            >
              View Reports →
            </button>
          </div>
          {recentSales.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
              No invoices billed yet. Click <b>New Bill (POS)</b> to create your first sale.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-[11px] font-semibold uppercase text-slate-400">
                  <tr>
                    <th className="py-2">Invoice #</th>
                    <th className="py-2">Customer</th>
                    <th className="py-2">Time</th>
                    <th className="py-2 text-right">Amount</th>
                    <th className="py-2 text-right">Print</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentSales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-mono font-bold text-slate-800">
                        {s.invoiceNumber}
                      </td>
                      <td className="py-2.5 text-slate-700">{s.customerName}</td>
                      <td className="py-2.5 text-slate-500">{formatDateTime(s.createdAt)}</td>
                      <td className="py-2.5 text-right font-bold text-slate-900">
                        {formatCurrency(s.grandTotal, sym)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          onClick={() => setPreviewSale(s)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                          title="View / Print Invoice"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Inventory Attention Needed</h3>
            <button
              onClick={() => setActiveTab('purchases')}
              className="text-xs font-semibold text-indigo-600 hover:underline"
            >
              Restock PO →
            </button>
          </div>
          {lowStockItems.length === 0 && expiringBatches.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
              {variants.length === 0
                ? 'Add products in Catalog & Stock to monitor stock levels.'
                : 'All inventory stock levels & expiry dates look healthy!'}
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {lowStockItems.slice(0, 4).map(({ product, variant }) => (
                <div
                  key={variant.id}
                  className="flex items-center justify-between rounded-xl bg-rose-50/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{product.name}</div>
                    <div className="text-[11px] text-slate-500">{variant.variantName}</div>
                  </div>
                  <span className="shrink-0 rounded-lg bg-rose-100 px-2 py-0.5 font-bold text-rose-700">
                    {variant.stock} {product.baseUnit} left
                  </span>
                </div>
              ))}
              {expiringBatches.slice(0, 3).map((b) => {
                const p = productMap.get(b.productId);
                const d = daysUntil(b.expiryDate);
                return (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      <div className="truncate">
                        <span className="font-bold text-slate-900">{p?.name || 'Batch'}</span>{' '}
                        <span className="text-slate-500">({b.batchNumber})</span>
                      </div>
                    </div>
                    <span className="shrink-0 font-bold text-amber-800">
                      {d < 0 ? 'Expired' : `${d}d left`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <InvoicePrintModal
        isOpen={Boolean(previewSale)}
        onClose={() => setPreviewSale(null)}
        sale={previewSale}
      />
    </div>
  );
}
