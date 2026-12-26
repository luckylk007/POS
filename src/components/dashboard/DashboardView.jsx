import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowUpRight,
  Download,
  MoreHorizontal,
  Plus,
  Printer,
  TrendingUp,
  TrendingDown,
  ShoppingBag,
  Package,
  Truck,
  BookOpen,
  Calculator,
} from 'lucide-react';
import { db } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { exportToCsv, formatCurrency, formatDateTime, getTodayDateStr } from '../../utils/formatters';
import { round2 } from '../../utils/posCalculations';
import InvoicePrintModal from '../pos/InvoicePrintModal';

export default function DashboardView() {
  const { settings, setActiveTab, addToast } = useApp();
  const [previewSale, setPreviewSale] = useState(null);
  const [analyticsRange, setAnalyticsRange] = useState('year'); // '7d' | 'year'
  const [hoveredBarIdx, setHoveredBarIdx] = useState(null);
  const [hoveredRevIdx, setHoveredRevIdx] = useState(null);

  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const variants = useLiveQuery(() => db.variants.toArray(), [], []);
  const sales = useLiveQuery(
    () =>
      db.sales
        .orderBy('createdAt')
        .reverse()
        .filter((s) => s.status !== 'voided')
        .toArray(),
    [],
    []
  );
  const returns = useLiveQuery(() => db.saleReturns.toArray(), [], []);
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

  // 1. Main Sales Analytics Bars (12 Months of Current Year OR Last 7 Days)
  const analyticsData = useMemo(() => {
    if (analyticsRange === '7d') {
      const items = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        const label = d.toLocaleDateString('en-IN', { weekday: 'short' });
        const daySales = sales.filter((s) => (s.createdAt || '').slice(0, 10) === key);
        const dayRets = returns.filter((r) => (r.createdAt || '').slice(0, 10) === key);
        const soldCount = daySales.reduce(
          (acc, s) => acc + (s.items || []).reduce((x, it) => x + Number(it.qty || 0), 0),
          0
        );
        const revenue = round2(daySales.reduce((acc, s) => acc + Number(s.grandTotal || 0), 0));
        items.push({
          key,
          label,
          fullLabel: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
          revenue,
          soldCount: round2(soldCount),
          returnCount: dayRets.length,
          invoices: daySales.length,
        });
      }
      const maxRev = Math.max(1, ...items.map((x) => x.revenue));
      return { items, maxRev };
    }

    // 12 months of current year
    const year = new Date().getFullYear();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const items = monthNames.map((mName, idx) => {
      const prefix = `${year}-${String(idx + 1).padStart(2, '0')}`;
      const mSales = sales.filter((s) => (s.createdAt || '').startsWith(prefix));
      const mRets = returns.filter((r) => (r.createdAt || '').startsWith(prefix));
      const soldCount = mSales.reduce(
        (acc, s) => acc + (s.items || []).reduce((x, it) => x + Number(it.qty || 0), 0),
        0
      );
      const revenue = round2(mSales.reduce((acc, s) => acc + Number(s.grandTotal || 0), 0));
      return {
        key: prefix,
        label: mName,
        fullLabel: `${mName}, ${year}`,
        revenue,
        soldCount: round2(soldCount),
        returnCount: mRets.length,
        invoices: mSales.length,
      };
    });
    const maxRev = Math.max(1, ...items.map((x) => x.revenue));
    return { items, maxRev };
  }, [sales, returns, analyticsRange]);

  const activeBarIndex =
    hoveredBarIdx !== null
      ? hoveredBarIdx
      : analyticsRange === 'year'
      ? new Date().getMonth()
      : analyticsData.items.length - 1;

  // 2. Payment / Category Ring Breakdown
  const ringData = useMemo(() => {
    const counts = { Cash: 0, Digital: 0, Khata: 0 };
    for (const s of sales) {
      for (const p of s.payments || []) {
        if (p.mode === 'Cash') counts.Cash += Math.max(0, Number(p.amount) - Number(s.changeGiven || 0));
        else if (p.mode === 'Khata') counts.Khata += Number(p.amount || 0);
        else counts.Digital += Number(p.amount || 0);
      }
    }
    const total = counts.Cash + counts.Digital + counts.Khata;
    if (total <= 0) {
      return {
        total: 0,
        segments: [
          { label: 'Cash', pct: 40, color: '#222026' },
          { label: 'UPI / Card', pct: 35, color: '#877FC1' },
          { label: 'Khata', pct: 25, color: '#DBD3F5' },
        ],
        isEmpty: true,
      };
    }
    const cashPct = Math.round((counts.Cash / total) * 100);
    const digPct = Math.round((counts.Digital / total) * 100);
    const khataPct = Math.max(0, 100 - cashPct - digPct);
    return {
      total,
      segments: [
        { label: 'Cash', pct: cashPct, color: '#222026' },
        { label: 'UPI / Card', pct: digPct, color: '#877FC1' },
        { label: 'Khata', pct: khataPct, color: '#DBD3F5' },
      ],
      isEmpty: false,
    };
  }, [sales]);

  // 3. Right Column KPI Cards
  const totalRevenue = useMemo(
    () => round2(sales.reduce((acc, s) => acc + Number(s.grandTotal || 0), 0)),
    [sales]
  );

  const todayStats = useMemo(() => {
    const todaySales = sales.filter((s) => (s.createdAt || '').slice(0, 10) === today);
    return {
      count: todaySales.length,
      revenue: round2(todaySales.reduce((acc, s) => acc + Number(s.grandTotal || 0), 0)),
    };
  }, [sales, today]);

  const customerKhataSplit = useMemo(() => {
    const withDue = customers.filter((c) => Number(c.creditBalance || 0) > 0).length;
    const totalCust = customers.length;
    const duePct = totalCust > 0 ? Math.round((withDue / totalCust) * 100) : 0;
    const settledPct = totalCust > 0 ? 100 - duePct : 100;
    const receivable = round2(customers.reduce((s, c) => s + Number(c.creditBalance || 0), 0));
    const payable = round2(suppliers.reduce((s, p) => s + Number(p.payableBalance || 0), 0));
    return { totalCust, withDue, duePct, settledPct, receivable, payable };
  }, [customers, suppliers]);

  // Mini 7-day bars inside the Gradient Revenue Card
  const revenueMiniBars = useMemo(() => {
    const bars = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const val = round2(
        sales
          .filter((s) => (s.createdAt || '').slice(0, 10) === key)
          .reduce((acc, s) => acc + Number(s.grandTotal || 0), 0)
      );
      bars.push({ day: d.getDate(), val });
    }
    const maxVal = Math.max(1, ...bars.map((b) => b.val));
    return { bars, maxVal };
  }, [sales]);

  // Sparkline points for Total Orders card
  const orderSparkPath = useMemo(() => {
    const counts = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      counts.push(sales.filter((s) => (s.createdAt || '').slice(0, 10) === key).length);
    }
    const maxC = Math.max(1, ...counts);
    const pts = counts.map((c, idx) => {
      const x = 8 + idx * 36;
      const y = 44 - (c / maxC) * 30;
      return [x, y];
    });
    if (pts.length < 2) return { path: 'M8 38 Q 110 20, 224 14', last: [224, 14] };
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const cx = (x1 + x2) / 2;
      d += ` C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
    }
    return { path: d, last: pts[pts.length - 1] };
  }, [sales]);

  const todayRegister = useMemo(
    () => eodRegisters.find((r) => r.date === today) || null,
    [eodRegisters, today]
  );

  // Top product sales rows
  const productSalesRows = useMemo(() => {
    const soldMap = new Map();
    for (const s of sales) {
      for (const it of s.items || []) {
        if (!it.variantId) continue;
        soldMap.set(it.variantId, round2((soldMap.get(it.variantId) || 0) + Number(it.qty || 0)));
      }
    }
    return variants
      .map((v) => {
        const p = productMap.get(v.productId);
        return {
          variant: v,
          product: p,
          soldQty: soldMap.get(v.id) || 0,
        };
      })
      .filter((r) => r.product)
      .sort((a, b) => b.soldQty - a.soldQty)
      .slice(0, 4);
  }, [variants, productMap, sales]);

  const recentSales = sales.slice(0, 4);

  const handleExportDashboardCsv = () => {
    exportToCsv(
      `OmniPOS_Overview_${today}.csv`,
      ['Period', 'Invoices', 'Items Sold', 'Returns', 'Revenue'],
      analyticsData.items.map((x) => [x.fullLabel, x.invoices, x.soldCount, x.returnCount, x.revenue])
    );
    addToast('Exported sales overview CSV.', 'success');
  };

  // Donut Ring SVG math
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let cumulativePct = 0;

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto pr-1 pb-2">
      {/* Quick Shortcut Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex w-full sm:w-auto items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            onClick={() => setActiveTab('pos')}
            className="shrink-0 inline-flex items-center gap-2 rounded-2xl bg-[#222026] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#35323C] transition"
          >
            <ShoppingBag className="h-3.5 w-3.5 text-[#DBD3F5]" /> New Bill (POS)
          </button>
          <button
            onClick={() => setActiveTab('inventory')}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl border border-[#ECECEF] bg-white px-3.5 py-2 text-xs font-semibold text-[#222026] hover:border-[#877FC1] transition"
          >
            <Package className="h-3.5 w-3.5 text-[#877FC1]" /> Add / Manage Items
          </button>
          <button
            onClick={() => setActiveTab('purchases')}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl border border-[#ECECEF] bg-white px-3.5 py-2 text-xs font-semibold text-[#222026] hover:border-[#877FC1] transition"
          >
            <Truck className="h-3.5 w-3.5 text-[#877FC1]" /> Stock Inward
          </button>
          <button
            onClick={() => setActiveTab('khata')}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl border border-[#ECECEF] bg-white px-3.5 py-2 text-xs font-semibold text-[#222026] hover:border-[#877FC1] transition"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#877FC1]" /> Khata Ledger
          </button>
        </div>

        <button
          onClick={() => setActiveTab('eod')}
          className="inline-flex items-center gap-2 rounded-2xl border border-[#ECECEF] bg-white px-3.5 py-2 text-xs font-semibold text-[#222026] hover:border-[#877FC1] transition"
        >
          <Calculator className="h-3.5 w-3.5 text-[#877FC1]" />
          <span>
            Drawer:{' '}
            <b className={todayRegister?.status === 'open' ? 'text-emerald-600' : 'text-[#222026]'}>
              {todayRegister
                ? todayRegister.status === 'open'
                  ? 'Open'
                  : 'Closed'
                : 'Not Opened'}
            </b>
          </span>
        </button>
      </div>

      {/* Main Reference Bento Grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT 8 COLUMNS */}
        <div className="space-y-4 xl:col-span-8">
          {/* 1. Sales Analytics Card with Hatched Pattern Bars & Dark Floating Tooltip */}
          <div className="rounded-[24px] border border-[#ECECEF] bg-white p-5 transition-all duration-200 hover:shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-[#222026]">Sales Analytics</h2>
                <div className="mt-1 flex items-center gap-4 text-[11px] text-[#8E8D94]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#877FC1]" /> Revenue
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#DBD3F5]" /> Target / Capacity
                  </span>
                </div>
              </div>

              <div className="inline-flex rounded-full border border-[#ECECEF] bg-[#F5F6FA] p-1 text-xs font-semibold">
                <button
                  onClick={() => {
                    setAnalyticsRange('7d');
                    setHoveredBarIdx(null);
                  }}
                  className={`rounded-full px-3 py-1 transition ${
                    analyticsRange === '7d'
                      ? 'bg-white text-[#222026] shadow-2xs'
                      : 'text-[#8E8D94] hover:text-[#222026]'
                  }`}
                >
                  7 Days
                </button>
                <button
                  onClick={() => {
                    setAnalyticsRange('year');
                    setHoveredBarIdx(null);
                  }}
                  className={`rounded-full px-3 py-1 transition ${
                    analyticsRange === 'year'
                      ? 'bg-white text-[#222026] shadow-2xs'
                      : 'text-[#8E8D94] hover:text-[#222026]'
                  }`}
                >
                  This year
                </button>
              </div>
            </div>

            <div className="overflow-x-auto no-scrollbar -mx-1 px-1">
            <div className={`relative pt-12 ${analyticsRange === 'year' ? 'min-w-[460px] sm:min-w-0' : ''}`}>
              <div
                className={`grid items-end gap-2 sm:gap-3 h-44 ${
                  analyticsRange === '7d' ? 'grid-cols-7' : 'grid-cols-12'
                }`}
              >
                {analyticsData.items.map((bar, idx) => {
                  const fillPct =
                    bar.revenue > 0
                      ? Math.max(14, Math.round((bar.revenue / analyticsData.maxRev) * 82))
                      : 10;
                  const capPct = Math.min(100, fillPct + 22);
                  const isActive = idx === activeBarIndex;

                  return (
                    <div
                      key={bar.key}
                      onMouseEnter={() => setHoveredBarIdx(idx)}
                      onMouseLeave={() => setHoveredBarIdx(null)}
                      onClick={() => setHoveredBarIdx(idx)}
                      className="relative flex h-full flex-col items-center justify-end gap-2 cursor-pointer group"
                    >
                      {isActive && (
                        <div className="animate-item-in pointer-events-none absolute -top-11 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-xl bg-[#222026] px-3 py-1.5 text-[10px] text-white shadow-xl">
                          <div className="font-bold text-[#DBD3F5]">{bar.fullLabel}</div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#DBD3F5]" />
                            <span>
                              Sold {bar.soldCount} ({formatCurrency(bar.revenue, sym)})
                            </span>
                          </div>
                          {bar.returnCount > 0 && (
                            <div className="flex items-center gap-1.5">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#877FC1]" />
                              <span>Returns {bar.returnCount}</span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="relative flex w-full max-w-[34px] flex-1 items-end overflow-hidden rounded-t-xl">
                        {/* Hatched Capacity Background */}
                        <div
                          style={{ height: `${capPct}%` }}
                          className="bg-hatched-lavender relative flex w-full items-end rounded-t-xl transition-all duration-500 ease-out"
                        >
                          {/* Solid Lavender / Violet Bar Fill */}
                          <div
                            style={{ height: `${Math.min(100, Math.round((fillPct / capPct) * 100))}%` }}
                            className={`w-full rounded-t-xl transition-all duration-500 ease-out ${
                              isActive
                                ? 'bg-[#877FC1]'
                                : 'bg-[#DBD3F5] group-hover:bg-[#877FC1]/80'
                            }`}
                          />
                        </div>
                      </div>

                      <span
                        className={`text-[11px] font-semibold ${
                          isActive ? 'text-[#222026]' : 'text-[#8E8D94]'
                        }`}
                      >
                        {bar.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            </div>
          </div>

          {/* 2. Middle Split: Payment Mix Ring + Last Activity */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {/* Payment / Channel Donut Card */}
            <div className="rounded-[24px] border border-[#ECECEF] bg-white p-5 md:col-span-5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-bold text-[#222026]">Payment Split</h3>
                <button
                  onClick={() => setActiveTab('reports')}
                  className="text-[#8E8D94] hover:text-[#222026]"
                  title="Open Reports"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </div>

              <div className="relative mx-auto my-3 flex h-36 w-36 items-center justify-center">
                <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90">
                  {ringData.segments.map((seg) => {
                    const dash = (seg.pct / 100) * circumference;
                    const offset = -(cumulativePct / 100) * circumference;
                    cumulativePct += seg.pct;
                    return (
                      <circle
                        key={seg.label}
                        cx="56"
                        cy="56"
                        r={radius}
                        fill="transparent"
                        stroke={seg.color}
                        strokeWidth="12"
                        strokeDasharray={`${Math.max(0, dash - 4)} ${circumference}`}
                        strokeDashoffset={offset}
                        strokeLinecap="round"
                        className="transition-all duration-500"
                      />
                    );
                  })}
                </svg>

                {/* Floating Pill Badges */}
                <span className="absolute -left-2 bottom-4 rounded-full border border-[#ECECEF] bg-white px-2 py-0.5 text-[10px] font-bold text-[#222026] shadow-xs">
                  {ringData.segments[0]?.pct}%
                </span>
                <span className="absolute right-0 top-3 rounded-full border border-[#ECECEF] bg-white px-2 py-0.5 text-[10px] font-bold text-[#222026] shadow-xs">
                  {ringData.segments[1]?.pct}%
                </span>
                <span className="absolute bottom-1 right-2 rounded-full border border-[#ECECEF] bg-white px-2 py-0.5 text-[10px] font-bold text-[#222026] shadow-xs">
                  {ringData.segments[2]?.pct}%
                </span>

                <div className="text-center">
                  <div className="text-[10px] font-semibold uppercase text-[#8E8D94]">
                    {ringData.isEmpty ? 'Sample Mix' : 'Collected'}
                  </div>
                  <div className="text-xs font-extrabold text-[#222026]">
                    {ringData.isEmpty ? '0 Bills' : formatCurrency(ringData.total, sym)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-center gap-3 text-[11px] font-medium text-[#6F6D78]">
                {ringData.segments.map((seg) => (
                  <span key={seg.label} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    {seg.label}
                  </span>
                ))}
              </div>
            </div>

            {/* Last Activity (Recent Invoices) */}
            <div className="rounded-[24px] border border-[#ECECEF] bg-white p-5 md:col-span-7 flex flex-col">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-[15px] font-bold text-[#222026]">Last activity</h3>
                <button
                  onClick={() => setActiveTab('pos')}
                  className="rounded-lg p-1 text-[#8E8D94] hover:bg-[#F5F6FA] hover:text-[#222026]"
                  title="Go to POS Billing"
                >
                  <ArrowUpRight className="h-4 w-4" />
                </button>
              </div>

              {recentSales.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[#E2E2E8] py-8 text-center text-xs text-[#8E8D94]">
                  No invoices yet. Click <b className="text-[#222026]">New Bill (POS)</b> to create your first sale.
                </div>
              ) : (
                <div className="space-y-3 flex-1">
                  {recentSales.map((s) => {
                    const initials = (s.customerName || 'WK')
                      .split(' ')
                      .map((w) => w[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase();
                    const isReturned = s.status === 'returned' || s.status === 'partial_return';
                    const itemCount = s.items?.length || 0;
                    return (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-3 rounded-2xl px-1.5 py-1 transition hover:bg-[#F5F6FA]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EDE9FA] text-xs font-bold text-[#222026]">
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-[#222026]">
                              {s.customerName}
                            </div>
                            <div
                              className={`text-[11px] font-semibold ${
                                isReturned ? 'text-rose-500' : 'text-emerald-600'
                              }`}
                            >
                              {isReturned ? 'Return' : 'Paid'}
                            </div>
                          </div>
                        </div>

                        <div className="hidden sm:block font-mono text-xs text-[#8E8D94]">
                          #{s.invoiceNumber.slice(-7)}
                        </div>

                        <div className="text-xs font-bold text-[#222026] tabular-nums">
                          {formatCurrency(s.grandTotal, sym)}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full bg-[#DBD3F5] px-2 py-0.5 text-[10px] font-bold text-[#222026]">
                            {itemCount} {itemCount === 1 ? 'item' : 'items'}
                          </span>
                          <button
                            onClick={() => setPreviewSale(s)}
                            className="rounded-lg p-1 text-[#8E8D94] hover:bg-white hover:text-[#222026]"
                            title="Print Invoice"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 3. Product Sales Minimalist Table */}
          <div className="rounded-[24px] border border-[#ECECEF] bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#222026]">Product sales</h3>
              <button
                onClick={() => setActiveTab('inventory')}
                className="rounded-lg p-1 text-[#8E8D94] hover:bg-[#F5F6FA] hover:text-[#222026]"
                title="Open Catalog & Stock"
              >
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>

            {productSalesRows.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E2E2E8] py-7 text-center text-xs text-[#8E8D94]">
                No catalog items added yet. Click{' '}
                <button
                  onClick={() => setActiveTab('inventory')}
                  className="font-bold text-[#877FC1] hover:underline"
                >
                  Catalog & Stock
                </button>{' '}
                to add your first product.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[11px] font-semibold text-[#8E8D94]">
                      <th className="pb-2.5">Item</th>
                      <th className="pb-2.5">Stock</th>
                      <th className="pb-2.5">Retail Price</th>
                      <th className="pb-2.5">GST</th>
                      <th className="pb-2.5">Wholesale</th>
                      <th className="pb-2.5 text-right">Items sold</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F2F6]">
                    {productSalesRows.map(({ product, variant, soldQty }) => {
                      const threshold = Number(
                        variant.minStockThreshold ?? product.minStockThreshold ?? 5
                      );
                      const isLow = Number(variant.stock) <= threshold;
                      return (
                        <tr key={variant.id} className="hover:bg-[#F5F6FA]/70 transition">
                          <td className="py-3">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F5F6FA] text-[#877FC1]">
                                <Package className="h-4 w-4" />
                              </div>
                              <div>
                                <div className="font-bold text-[#222026]">{product.name}</div>
                                <div className="text-[11px] text-[#8E8D94]">
                                  {variant.variantName}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3">
                            <span
                              className={`font-semibold ${
                                isLow ? 'text-rose-600' : 'text-[#222026]'
                              }`}
                            >
                              {variant.stock} {product.baseUnit}
                            </span>
                          </td>
                          <td className="py-3 font-semibold text-[#222026] tabular-nums">
                            {formatCurrency(variant.retailPrice, sym)}
                          </td>
                          <td className="py-3 font-semibold text-emerald-600">
                            {product.taxRate}%
                          </td>
                          <td className="py-3 font-semibold text-[#222026] tabular-nums">
                            {variant.wholesalePrice > 0
                              ? formatCurrency(variant.wholesalePrice, sym)
                              : '—'}
                          </td>
                          <td className="py-3 text-right font-bold text-[#222026] tabular-nums">
                            {soldQty}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT 4 COLUMNS — Signature 3 Bento Cards + Export CTA */}
        <div className="flex flex-col gap-4 xl:col-span-4">
          {/* Card 1: Dark Charcoal Customers & Khata Card */}
          <div className="rounded-[24px] bg-[#222026] p-5 text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-white/90">Total Customers & Khata</span>
              <button
                onClick={() => setActiveTab('khata')}
                className="text-white/50 hover:text-white"
                title="Open Khata & CRM"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="text-3xl font-bold tracking-tight tabular-nums">
                {customerKhataSplit.totalCust}
              </span>
              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-400">
                <TrendingUp className="h-3.5 w-3.5" /> Due:{' '}
                {formatCurrency(customerKhataSplit.receivable, sym)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-white/55">
              Supplier Payable: {formatCurrency(customerKhataSplit.payable, sym)}
            </p>

            {/* Hatched + Solid White Split Bar */}
            <div className="mt-4 flex h-12 items-center gap-1.5 rounded-2xl overflow-hidden">
              <div
                style={{ width: `${Math.max(24, customerKhataSplit.duePct)}%` }}
                className="bg-hatched-dark flex h-full items-center rounded-xl px-3 text-xs font-bold text-white transition-all duration-500"
              >
                {customerKhataSplit.duePct}%
              </div>
              <div
                style={{ width: `${Math.max(24, customerKhataSplit.settledPct)}%` }}
                className="flex h-full items-center justify-end rounded-xl bg-white px-3 text-xs font-bold text-[#222026] transition-all duration-500"
              >
                {customerKhataSplit.settledPct}%
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-[11px] text-white/75">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full border border-white" /> Khata Due
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-white" /> Settled
              </span>
            </div>
          </div>

          {/* Card 2: Violet-to-Blush Gradient Revenue Card */}
          <div className="card-gradient-revenue rounded-[24px] p-5 text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-white/95">Total Revenue</span>
              <button
                onClick={() => setActiveTab('reports')}
                className="text-white/70 hover:text-white"
                title="View Revenue Reports"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="text-3xl font-bold tracking-tight tabular-nums">
                {formatCurrency(totalRevenue, sym)}
              </span>
              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-white/85">
                {todayStats.revenue > 0 ? (
                  <>
                    <TrendingUp className="h-3.5 w-3.5" /> Today {formatCurrency(todayStats.revenue, sym)}
                  </>
                ) : (
                  <>
                    <TrendingDown className="h-3.5 w-3.5" /> Today 0
                  </>
                )}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-white/75">
              {sales.length} total completed invoice(s)
            </p>

            {/* White Mini Bars with Dashed Baseline & Floating Dark Pill */}
            <div className="relative mt-5">
              <div className="pointer-events-none absolute inset-x-0 bottom-8 border-b border-dashed border-white/50" />
              <div className="grid grid-cols-7 items-end gap-2 h-24 pt-6">
                {revenueMiniBars.bars.map((b, idx) => {
                  const hPct =
                    b.val > 0
                      ? Math.max(22, Math.round((b.val / revenueMiniBars.maxVal) * 100))
                      : 18;
                  const isActive =
                    hoveredRevIdx !== null
                      ? hoveredRevIdx === idx
                      : idx === revenueMiniBars.bars.length - 1;
                  return (
                    <div
                      key={idx}
                      onMouseEnter={() => setHoveredRevIdx(idx)}
                      onMouseLeave={() => setHoveredRevIdx(null)}
                      onClick={() => setHoveredRevIdx(idx)}
                      className="relative flex h-full flex-col items-center justify-end gap-1.5 cursor-pointer"
                    >
                      {isActive && (
                        <div className="animate-item-in pointer-events-none absolute -top-4 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#222026] px-2 py-1 text-[10px] font-bold text-white shadow-md">
                          {formatCurrency(b.val, sym)}
                        </div>
                      )}
                      <div
                        style={{ height: `${hPct}%` }}
                        className={`w-full rounded-lg transition-all duration-300 ${
                          isActive ? 'bg-[#222026]' : 'bg-white/90 hover:bg-white'
                        }`}
                      />
                      <span className="text-[10px] font-semibold text-white/85">{b.day}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Card 3: Warm Peach Gradient Total Orders & Sparkline Card */}
          <div className="card-gradient-orders rounded-[24px] p-5 text-[#222026] shadow-sm transition-all duration-200 hover:-translate-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#222026]">Total Orders</span>
              <button
                onClick={() => setActiveTab('pos')}
                className="text-[#8E8D94] hover:text-[#222026]"
                title="Open POS Billing"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="text-3xl font-bold tracking-tight tabular-nums">
                {sales.length.toLocaleString('en-IN')}
              </span>
              <span className="inline-flex items-center gap-0.5 text-xs font-bold text-emerald-600">
                <TrendingUp className="h-3.5 w-3.5" /> +{todayStats.count} today
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#7D736B]">
              Backup:{' '}
              {settings.lastDriveBackupAt
                ? `Cloud synced ${formatDateTime(settings.lastDriveBackupAt)}`
                : settings.lastLocalBackupDate
                ? `Local ${settings.lastLocalBackupDate}`
                : 'Configure Backup in Settings'}
            </p>

            {/* Smooth SVG Sparkline Curve */}
            <div className="mt-3">
              <svg viewBox="0 0 232 54" className="w-full h-14 overflow-visible">
                <path
                  d={orderSparkPath.path}
                  fill="none"
                  stroke="#222026"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <circle
                  cx={orderSparkPath.last[0]}
                  cy={orderSparkPath.last[1]}
                  r="4.5"
                  fill="#222026"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
              </svg>
              <div className="flex justify-between text-[10px] font-semibold text-[#7D736B]">
                <span>7 days ago</span>
                <span>Midweek</span>
                <span>Today</span>
              </div>
            </div>
          </div>

          {/* Card 4: Dark Charcoal Action Button */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={handleExportDashboardCsv}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#222026] px-4 py-3.5 text-xs font-bold text-white shadow-sm hover:bg-[#34313C] transition"
            >
              <Download className="h-4 w-4 text-[#DBD3F5]" /> Export statistics
            </button>
            <button
              onClick={() => setActiveTab('pos')}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#877FC1] px-4 py-3.5 text-xs font-bold text-white shadow-sm hover:bg-[#766EB3] transition"
            >
              <Plus className="h-4 w-4" /> Start Billing
            </button>
          </div>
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
