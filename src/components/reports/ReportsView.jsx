import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  Download,
  Lock,
  TrendingUp,
  AlertTriangle,
  PackageX,
  Receipt,
  FileText,
  Calendar,
} from 'lucide-react';
import { db } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { exportToCsv, formatCurrency, formatDate, formatDateTime } from '../../utils/formatters';
import { round2 } from '../../utils/posCalculations';
import PinOverrideModal from '../common/PinOverrideModal';

function toLocalYmd(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPreviousMonthOptions(sales) {
  const map = new Map();
  const now = new Date();
  // Always include the last 12 previous months
  for (let i = 1; i <= 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    map.set(ym, label);
  }
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  for (const s of sales) {
    const ym = (s.createdAt || '').slice(0, 7);
    if (ym && ym < currentYm && !map.has(ym)) {
      const [y, m] = ym.split('-').map(Number);
      const d = new Date(y, (m || 1) - 1, 1);
      map.set(ym, d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }));
    }
  }
  return Array.from(map.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([value, label]) => ({ value, label }));
}

export default function ReportsView() {
  const { isAdmin, settings } = useApp();
  const [reportTab, setReportTab] = useState('sales'); // 'sales' | 'profit' | 'dead' | 'low' | 'gst'
  const [salesGranularity, setSalesGranularity] = useState('daily'); // 'daily' | 'monthly'
  const [deadDays, setDeadDays] = useState(Number(settings.deadStockDays || 30));
  const [profitUnlocked, setProfitUnlocked] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);

  // Date filter states
  const [datePreset, setDatePreset] = useState('all'); // 'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'prev_month' | 'this_year' | 'last_year' | 'custom'
  const [selectedPrevMonth, setSelectedPrevMonth] = useState(() => {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [printingPdf, setPrintingPdf] = useState(false);
  const [reportSearch, setReportSearch] = useState('');
  const [gstRateFilter, setGstRateFilter] = useState('ALL');

  const sales = useLiveQuery(
    () => db.sales.filter((s) => s.status !== 'voided').toArray(),
    [],
    []
  );
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const variants = useLiveQuery(() => db.variants.toArray(), [], []);

  const sym = settings.currencySymbol || '₹';

  const productMap = useMemo(() => {
    const m = new Map();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const prevMonthOptions = useMemo(() => getPreviousMonthOptions(sales), [sales]);

  // Compute active date range { startYmd, endYmd, label }
  const activeRange = useMemo(() => {
    const now = new Date();
    const todayStr = toLocalYmd(now);

    if (datePreset === 'today') {
      return { start: todayStr, end: todayStr, label: `Today (${todayStr})` };
    }
    if (datePreset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const yStr = toLocalYmd(y);
      return { start: yStr, end: yStr, label: `Yesterday (${yStr})` };
    }
    if (datePreset === 'this_week') {
      const day = now.getDay();
      const diffToMon = day === 0 ? 6 : day - 1;
      const mon = new Date(now);
      mon.setDate(now.getDate() - diffToMon);
      const sun = new Date(mon);
      sun.setDate(mon.getDate() + 6);
      return {
        start: toLocalYmd(mon),
        end: toLocalYmd(sun),
        label: `This Week (${toLocalYmd(mon)} to ${toLocalYmd(sun)})`,
      };
    }
    if (datePreset === 'this_month') {
      const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      const endD = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return {
        start,
        end: toLocalYmd(endD),
        label: `This Month (${now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })})`,
      };
    }
    if (datePreset === 'prev_month') {
      const [y, m] = (selectedPrevMonth || '').split('-').map(Number);
      if (y && m) {
        const startD = new Date(y, m - 1, 1);
        const endD = new Date(y, m, 0);
        const lbl = startD.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
        return { start: toLocalYmd(startD), end: toLocalYmd(endD), label: lbl };
      }
    }
    if (datePreset === 'this_year') {
      const y = now.getFullYear();
      return { start: `${y}-01-01`, end: `${y}-12-31`, label: `This Year (${y})` };
    }
    if (datePreset === 'last_year') {
      const y = now.getFullYear() - 1;
      return { start: `${y}-01-01`, end: `${y}-12-31`, label: `Last Year (${y})` };
    }
    if (datePreset === 'custom') {
      return {
        start: customFrom || '0000-01-01',
        end: customTo || '9999-12-31',
        label: `Custom (${customFrom || 'Start'} to ${customTo || 'End'})`,
      };
    }
    return { start: '', end: '', label: 'All Time' };
  }, [datePreset, selectedPrevMonth, customFrom, customTo]);

  const filteredSales = useMemo(() => {
    if (!activeRange.start && !activeRange.end) return sales;
    return sales.filter((s) => {
      const d = new Date(s.createdAt);
      const ymd = Number.isNaN(d.getTime()) ? (s.createdAt || '').slice(0, 10) : toLocalYmd(d);
      if (activeRange.start && ymd < activeRange.start) return false;
      if (activeRange.end && ymd > activeRange.end) return false;
      return true;
    });
  }, [sales, activeRange]);

  // 1. Daily / Monthly Sales Report + Grand Totals
  const salesRows = useMemo(() => {
    const map = new Map();
    for (const s of filteredSales) {
      const d = new Date(s.createdAt);
      const localYmd = Number.isNaN(d.getTime())
        ? (s.createdAt || '').slice(0, 10)
        : toLocalYmd(d);
      const period = salesGranularity === 'daily' ? localYmd : localYmd.slice(0, 7);
      if (!map.has(period)) {
        map.set(period, {
          period,
          invoices: 0,
          revenue: 0,
          tax: 0,
          discounts: 0,
          cash: 0,
          digital: 0,
          khata: 0,
        });
      }
      const row = map.get(period);
      row.invoices += 1;
      row.revenue = round2(row.revenue + Number(s.grandTotal || 0));
      row.tax = round2(row.tax + Number(s.taxTotal || 0));
      row.discounts = round2(
        row.discounts + Number(s.cartDiscountAmount || 0) + Number(s.itemDiscountTotal || 0)
      );
      for (const p of s.payments || []) {
        if (p.mode === 'Cash')
          row.cash = round2(row.cash + Math.max(0, Number(p.amount) - Number(s.changeGiven || 0)));
        else if (p.mode === 'Khata') row.khata = round2(row.khata + Number(p.amount));
        else row.digital = round2(row.digital + Number(p.amount));
      }
    }
    return Array.from(map.values()).sort((a, b) => b.period.localeCompare(a.period));
  }, [filteredSales, salesGranularity]);

  const salesTotals = useMemo(() => {
    return salesRows.reduce(
      (acc, r) => ({
        invoices: acc.invoices + r.invoices,
        cash: round2(acc.cash + r.cash),
        digital: round2(acc.digital + r.digital),
        khata: round2(acc.khata + r.khata),
        discounts: round2(acc.discounts + r.discounts),
        tax: round2(acc.tax + r.tax),
        revenue: round2(acc.revenue + r.revenue),
      }),
      { invoices: 0, cash: 0, digital: 0, khata: 0, discounts: 0, tax: 0, revenue: 0 }
    );
  }, [salesRows]);

  // 2. Item-wise Profit Margin + Grand Totals
  const profitRows = useMemo(() => {
    const map = new Map();
    for (const s of filteredSales) {
      for (const it of s.items || []) {
        const key = it.variantId || it.name;
        if (!map.has(key)) {
          map.set(key, {
            name: it.name,
            variantName: it.variantName || '',
            qtySold: 0,
            revenue: 0,
            cost: 0,
          });
        }
        const row = map.get(key);
        const netQty = Math.max(0, Number(it.qty) - Number(it.returnedQty || 0));
        const baseUnits = netQty * Number(it.uomFactor || 1);
        const rev = Number(it.qty) > 0 ? (Number(it.lineTotal) / Number(it.qty)) * netQty : 0;
        row.qtySold = round2(row.qtySold + baseUnits);
        row.revenue = round2(row.revenue + rev);
        row.cost = round2(row.cost + baseUnits * Number(it.costPrice || 0));
      }
    }
    return Array.from(map.values())
      .map((r) => {
        const profit = round2(r.revenue - r.cost);
        const marginPct = r.revenue > 0 ? round2((profit / r.revenue) * 100) : 0;
        return { ...r, profit, marginPct };
      })
      .filter((r) => {
        const q = reportSearch.trim().toLowerCase();
        if (!q) return true;
        return r.name.toLowerCase().includes(q) || (r.variantName || '').toLowerCase().includes(q);
      })
      .sort((a, b) => b.profit - a.profit);
  }, [filteredSales, reportSearch]);

  const profitTotals = useMemo(() => {
    const agg = profitRows.reduce(
      (acc, r) => ({
        qtySold: round2(acc.qtySold + r.qtySold),
        revenue: round2(acc.revenue + r.revenue),
        cost: round2(acc.cost + r.cost),
        profit: round2(acc.profit + r.profit),
      }),
      { qtySold: 0, revenue: 0, cost: 0, profit: 0 }
    );
    return {
      ...agg,
      marginPct: agg.revenue > 0 ? round2((agg.profit / agg.revenue) * 100) : 0,
    };
  }, [profitRows]);

  // 3. Dead Stock Report
  const deadStockRows = useMemo(() => {
    const cutoff = Date.now() - Number(deadDays || 30) * 24 * 60 * 60 * 1000;
    const lastSoldMap = new Map();
    for (const s of sales) {
      const ts = new Date(s.createdAt).getTime();
      for (const it of s.items || []) {
        if (!it.variantId) continue;
        const prev = lastSoldMap.get(it.variantId) || 0;
        if (ts > prev) lastSoldMap.set(it.variantId, ts);
      }
    }

    return variants
      .filter((v) => Number(v.stock) > 0)
      .filter((v) => {
        const lastTs = lastSoldMap.get(v.id);
        return !lastTs || lastTs < cutoff;
      })
      .map((v) => {
        const p = productMap.get(v.productId);
        const lastTs = lastSoldMap.get(v.id);
        return {
          name: p?.name || 'Unknown',
          variantName: v.variantName,
          sku: v.sku,
          stock: Number(v.stock || 0),
          unit: p?.baseUnit || 'Pcs',
          stockValue: round2(Number(v.stock) * Number(v.costPrice || 0)),
          lastSold: lastTs ? formatDate(new Date(lastTs).toISOString()) : 'Never Sold',
        };
      })
      .filter((r) => {
        const q = reportSearch.trim().toLowerCase();
        if (!q) return true;
        return r.name.toLowerCase().includes(q) || (r.sku || '').toLowerCase().includes(q);
      });
  }, [variants, productMap, sales, deadDays, reportSearch]);

  const deadTotals = useMemo(
    () =>
      deadStockRows.reduce(
        (acc, r) => ({
          stock: round2(acc.stock + r.stock),
          stockValue: round2(acc.stockValue + r.stockValue),
        }),
        { stock: 0, stockValue: 0 }
      ),
    [deadStockRows]
  );

  // 4. Low Stock Report
  const lowStockRows = useMemo(() => {
    return variants
      .map((v) => {
        const p = productMap.get(v.productId);
        const threshold = Number(v.minStockThreshold ?? p?.minStockThreshold ?? 5);
        return {
          name: p?.name || 'Unknown',
          variantName: v.variantName,
          sku: v.sku,
          stock: Number(v.stock || 0),
          threshold,
          shortfall: round2(Math.max(0, threshold - Number(v.stock || 0))),
          unit: p?.baseUnit || 'Pcs',
        };
      })
      .filter((r) => {
        if (r.stock > r.threshold) return false;
        const q = reportSearch.trim().toLowerCase();
        if (!q) return true;
        return r.name.toLowerCase().includes(q) || (r.sku || '').toLowerCase().includes(q);
      });
  }, [variants, productMap, reportSearch]);

  // 5. Tax / GST Summary + Grand Totals
  const gstRows = useMemo(() => {
    const map = new Map();
    for (const s of filteredSales) {
      for (const [rate, vals] of Object.entries(s.taxBreakdown || {})) {
        if (!map.has(rate)) {
          map.set(rate, { rate: Number(rate), taxable: 0, totalTax: 0 });
        }
        const row = map.get(rate);
        row.taxable = round2(row.taxable + Number(vals.taxable || 0));
        row.totalTax = round2(row.totalTax + Number(vals.tax || 0));
      }
    }
    return Array.from(map.values())
      .map((r) => ({
        ...r,
        cgst: round2(r.totalTax / 2),
        sgst: round2(r.totalTax / 2),
      }))
      .filter((r) => gstRateFilter === 'ALL' || String(r.rate) === gstRateFilter)
      .sort((a, b) => a.rate - b.rate);
  }, [filteredSales, gstRateFilter]);

  const gstTotals = useMemo(
    () =>
      gstRows.reduce(
        (acc, r) => ({
          taxable: round2(acc.taxable + r.taxable),
          cgst: round2(acc.cgst + r.cgst),
          sgst: round2(acc.sgst + r.sgst),
          totalTax: round2(acc.totalTax + r.totalTax),
        }),
        { taxable: 0, cgst: 0, sgst: 0, totalTax: 0 }
      ),
    [gstRows]
  );

  const handleOpenProfitTab = () => {
    if (!isAdmin && !profitUnlocked) {
      setPinModalOpen(true);
      return;
    }
    setReportTab('profit');
  };

  const getReportExportData = () => {
    if (reportTab === 'sales') {
      return {
        title: `${salesGranularity === 'daily' ? 'Daily' : 'Monthly'} Sales Report`,
        fileBase: `OmniPOS_Sales_${salesGranularity}`,
        headers: ['Period', 'Invoices', 'Cash', 'UPI / Card', 'Khata', 'Discounts', 'GST Tax', 'Total Revenue'],
        rows: salesRows.map((r) => [
          r.period,
          r.invoices,
          r.cash,
          r.digital,
          r.khata,
          r.discounts,
          r.tax,
          r.revenue,
        ]),
        totalRow: [
          'GRAND TOTAL',
          salesTotals.invoices,
          salesTotals.cash,
          salesTotals.digital,
          salesTotals.khata,
          salesTotals.discounts,
          salesTotals.tax,
          salesTotals.revenue,
        ],
      };
    }
    if (reportTab === 'profit') {
      return {
        title: 'Item-wise Profit Margin Report',
        fileBase: 'OmniPOS_Item_Profit_Margin',
        headers: ['Item', 'Variant', 'Base Qty Sold', 'Revenue', 'Cost', 'Gross Profit', 'Margin %'],
        rows: profitRows.map((r) => [
          r.name,
          r.variantName,
          r.qtySold,
          r.revenue,
          r.cost,
          r.profit,
          r.marginPct,
        ]),
        totalRow: [
          'GRAND TOTAL',
          '',
          profitTotals.qtySold,
          profitTotals.revenue,
          profitTotals.cost,
          profitTotals.profit,
          `${profitTotals.marginPct}%`,
        ],
      };
    }
    if (reportTab === 'dead') {
      return {
        title: `Dead Stock Report (Unsold ${deadDays}+ Days)`,
        fileBase: `OmniPOS_Dead_Stock_${deadDays}d`,
        headers: isAdmin
          ? ['Item', 'Variant', 'SKU', 'Stock', 'Unit', 'Cost Value', 'Last Sold']
          : ['Item', 'Variant', 'SKU', 'Stock', 'Unit', 'Last Sold'],
        rows: deadStockRows.map((r) =>
          isAdmin
            ? [r.name, r.variantName, r.sku, r.stock, r.unit, r.stockValue, r.lastSold]
            : [r.name, r.variantName, r.sku, r.stock, r.unit, r.lastSold]
        ),
        totalRow: isAdmin
          ? ['GRAND TOTAL', '', `${deadStockRows.length} SKUs`, deadTotals.stock, '', deadTotals.stockValue, '']
          : ['GRAND TOTAL', '', `${deadStockRows.length} SKUs`, deadTotals.stock, '', ''],
      };
    }
    if (reportTab === 'low') {
      const totalShortfall = round2(lowStockRows.reduce((s, r) => s + r.shortfall, 0));
      return {
        title: 'Low Stock Alert Report',
        fileBase: 'OmniPOS_Low_Stock',
        headers: ['Item', 'Variant', 'SKU', 'Current Stock', 'Min Threshold', 'Shortfall', 'Unit'],
        rows: lowStockRows.map((r) => [
          r.name,
          r.variantName,
          r.sku,
          r.stock,
          r.threshold,
          r.shortfall,
          r.unit,
        ]),
        totalRow: ['GRAND TOTAL', '', `${lowStockRows.length} SKUs`, '', '', totalShortfall, ''],
      };
    }
    return {
      title: 'Tax / GST Slab Summary Report',
      fileBase: 'OmniPOS_GST_Summary',
      headers: ['GST Slab %', 'Taxable Value', 'CGST', 'SGST', 'Total Tax'],
      rows: gstRows.map((r) => [`${r.rate}%`, r.taxable, r.cgst, r.sgst, r.totalTax]),
      totalRow: [
        'GRAND TOTAL',
        gstTotals.taxable,
        gstTotals.cgst,
        gstTotals.sgst,
        gstTotals.totalTax,
      ],
    };
  };

  const handleExportCurrentCsv = () => {
    const exp = getReportExportData();
    exportToCsv(`${exp.fileBase}.csv`, exp.headers, [...exp.rows, exp.totalRow]);
  };

  const handleExportPdf = () => {
    setPrintingPdf(true);
  };

  useEffect(() => {
    if (!printingPdf) return;
    const onAfter = () => setPrintingPdf(false);
    window.addEventListener('afterprint', onAfter);
    const t = setTimeout(() => {
      window.print();
    }, 80);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', onAfter);
    };
  }, [printingPdf]);

  const showDateFilter = reportTab === 'sales' || reportTab === 'profit' || reportTab === 'gst';
  const pdfPayload = printingPdf ? getReportExportData() : null;

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Report Tabs & Export Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
        <div className="flex w-full sm:w-auto items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            onClick={() => setReportTab('sales')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'sales' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <BarChart3 className="h-4 w-4" /> Daily / Monthly Sales
          </button>
          <button
            onClick={handleOpenProfitTab}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'profit' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {!isAdmin && !profitUnlocked ? <Lock className="h-3.5 w-3.5" /> : <TrendingUp className="h-4 w-4" />}
            Item Profit Margin
          </button>
          <button
            onClick={() => setReportTab('dead')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'dead' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <PackageX className="h-4 w-4" /> Dead Stock
          </button>
          <button
            onClick={() => setReportTab('low')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'low' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <AlertTriangle className="h-4 w-4" /> Low Stock ({lowStockRows.length})
          </button>
          <button
            onClick={() => setReportTab('gst')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'gst' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <Receipt className="h-4 w-4" /> Tax / GST Summary
          </button>
        </div>

        <div className="flex w-full sm:w-auto items-center gap-2">
          <button
            onClick={handleExportCurrentCsv}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" /> Export CSV
          </button>
          <button
            onClick={handleExportPdf}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <FileText className="h-4 w-4" /> Export PDF
          </button>
        </div>
      </div>

      {/* Period Filter Bar for Sales, Profit & GST Reports */}
      {showDateFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white px-3.5 sm:px-4 py-2.5 sm:py-3 text-xs">
          <div className="flex w-full lg:w-auto items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <Calendar className="h-4 w-4 text-indigo-600 mr-1 shrink-0" />
            {[
              { id: 'all', label: 'All Time' },
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: 'this_week', label: 'This Week' },
              { id: 'this_month', label: 'This Month' },
              { id: 'prev_month', label: 'Previous Months' },
              { id: 'this_year', label: 'This Year' },
              { id: 'last_year', label: 'Last Year' },
              { id: 'custom', label: 'Custom' },
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={() => setDatePreset(opt.id)}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  datePreset === opt.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {datePreset === 'prev_month' && (
              <select
                value={selectedPrevMonth}
                onChange={(e) => setSelectedPrevMonth(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
              >
                {prevMonthOptions.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}

            {datePreset === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                />
              </div>
            )}

            {reportTab === 'sales' && (
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 font-semibold">
                <button
                  onClick={() => setSalesGranularity('daily')}
                  className={`rounded-md px-2.5 py-1 ${
                    salesGranularity === 'daily' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  Daily
                </button>
                <button
                  onClick={() => setSalesGranularity('monthly')}
                  className={`rounded-md px-2.5 py-1 ${
                    salesGranularity === 'monthly' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  Monthly
                </button>
              </div>
            )}

            <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
              {activeRange.label} • {filteredSales.length} bill(s)
            </span>
          </div>
        </div>
      )}

      {reportTab === 'dead' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-700">Unsold for at least (days):</span>
          <input
            type="number"
            min="1"
            value={deadDays}
            onChange={(e) => setDeadDays(Number(e.target.value || 1))}
            className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold"
          />
          <input
            type="text"
            value={reportSearch}
            onChange={(e) => setReportSearch(e.target.value)}
            placeholder="Filter by item or SKU..."
            className="flex-1 min-w-[180px] max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5"
          />
        </div>
      )}

      {(reportTab === 'profit' || reportTab === 'low' || reportTab === 'gst') && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(reportTab === 'profit' || reportTab === 'low') && (
            <input
              type="text"
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              placeholder="Filter items / SKU..."
              className="w-full sm:w-72 rounded-xl border border-slate-300 bg-white px-3 py-1.5"
            />
          )}
          {reportTab === 'gst' && (
            <select
              value={gstRateFilter}
              onChange={(e) => setGstRateFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold"
            >
              <option value="ALL">All GST Slabs</option>
              <option value="0">0% GST</option>
              <option value="5">5% GST</option>
              <option value="12">12% GST</option>
              <option value="18">18% GST</option>
              <option value="28">28% GST</option>
            </select>
          )}
        </div>
      )}

      {/* Report Table */}
      <div className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        {reportTab === 'sales' && (
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 font-semibold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Period</th>
                <th className="px-4 py-3 text-right">Invoices</th>
                <th className="px-4 py-3 text-right">Cash</th>
                <th className="px-4 py-3 text-right">UPI / Card</th>
                <th className="px-4 py-3 text-right">Khata</th>
                <th className="px-4 py-3 text-right">Discounts</th>
                <th className="px-4 py-3 text-right">GST Tax</th>
                <th className="px-4 py-3 text-right">Total Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {salesRows.map((r) => (
                <tr key={r.period} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-bold text-slate-900">{r.period}</td>
                  <td className="px-4 py-3 text-right">{r.invoices}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.cash, sym)}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.digital, sym)}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.khata, sym)}</td>
                  <td className="px-4 py-3 text-right text-rose-600">{formatCurrency(r.discounts, sym)}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.tax, sym)}</td>
                  <td className="px-4 py-3 text-right font-extrabold text-indigo-700">
                    {formatCurrency(r.revenue, sym)}
                  </td>
                </tr>
              ))}
              {salesRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    No sales records in {activeRange.label}.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="sticky bottom-0 border-t-2 border-slate-300 bg-slate-100 font-extrabold text-slate-900">
              <tr>
                <td className="px-4 py-3">GRAND TOTAL</td>
                <td className="px-4 py-3 text-right">{salesTotals.invoices}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(salesTotals.cash, sym)}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(salesTotals.digital, sym)}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(salesTotals.khata, sym)}</td>
                <td className="px-4 py-3 text-right text-rose-700">
                  {formatCurrency(salesTotals.discounts, sym)}
                </td>
                <td className="px-4 py-3 text-right">{formatCurrency(salesTotals.tax, sym)}</td>
                <td className="px-4 py-3 text-right text-sm text-indigo-700">
                  {formatCurrency(salesTotals.revenue, sym)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}

        {reportTab === 'profit' && (
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 font-semibold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Item / Variant</th>
                <th className="px-4 py-3 text-right">Qty Sold</th>
                <th className="px-4 py-3 text-right">Revenue</th>
                <th className="px-4 py-3 text-right">COGS (Cost)</th>
                <th className="px-4 py-3 text-right">Gross Profit</th>
                <th className="px-4 py-3 text-right">Margin %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {profitRows.map((r, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{r.name}</div>
                    <div className="text-slate-500">{r.variantName}</div>
                  </td>
                  <td className="px-4 py-3 text-right">{r.qtySold}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.revenue, sym)}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.cost, sym)}</td>
                  <td
                    className={`px-4 py-3 text-right font-bold ${
                      r.profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {formatCurrency(r.profit, sym)}
                  </td>
                  <td className="px-4 py-3 text-right font-bold">{r.marginPct}%</td>
                </tr>
              ))}
              {profitRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    No item sales in {activeRange.label}.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="sticky bottom-0 border-t-2 border-slate-300 bg-slate-100 font-extrabold text-slate-900">
              <tr>
                <td className="px-4 py-3">GRAND TOTAL</td>
                <td className="px-4 py-3 text-right">{profitTotals.qtySold}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(profitTotals.revenue, sym)}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(profitTotals.cost, sym)}</td>
                <td
                  className={`px-4 py-3 text-right text-sm ${
                    profitTotals.profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {formatCurrency(profitTotals.profit, sym)}
                </td>
                <td className="px-4 py-3 text-right">{profitTotals.marginPct}%</td>
              </tr>
            </tfoot>
          </table>
        )}

        {reportTab === 'dead' && (
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 font-semibold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Item / Variant</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3 text-right">Current Stock</th>
                {isAdmin && <th className="px-4 py-3 text-right">Locked Capital</th>}
                <th className="px-4 py-3">Last Sold</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deadStockRows.map((r, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {r.name} <span className="text-slate-500 font-normal">({r.variantName})</span>
                  </td>
                  <td className="px-4 py-3 font-mono">{r.sku}</td>
                  <td className="px-4 py-3 text-right font-bold">
                    {r.stock} {r.unit}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right text-amber-700 font-semibold">
                      {formatCurrency(r.stockValue, sym)}
                    </td>
                  )}
                  <td className="px-4 py-3 text-slate-500">{r.lastSold}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 border-t-2 border-slate-300 bg-slate-100 font-extrabold text-slate-900">
              <tr>
                <td className="px-4 py-3">GRAND TOTAL ({deadStockRows.length} SKUs)</td>
                <td className="px-4 py-3" />
                <td className="px-4 py-3 text-right">{deadTotals.stock}</td>
                {isAdmin && (
                  <td className="px-4 py-3 text-right text-amber-800">
                    {formatCurrency(deadTotals.stockValue, sym)}
                  </td>
                )}
                <td className="px-4 py-3" />
              </tr>
            </tfoot>
          </table>
        )}

        {reportTab === 'low' && (
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 font-semibold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Item / Variant</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3 text-right">Current Stock</th>
                <th className="px-4 py-3 text-right">Min Threshold</th>
                <th className="px-4 py-3 text-right">Shortfall</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lowStockRows.map((r, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {r.name} <span className="text-slate-500 font-normal">({r.variantName})</span>
                  </td>
                  <td className="px-4 py-3 font-mono">{r.sku}</td>
                  <td className="px-4 py-3 text-right font-bold text-rose-600">
                    {r.stock} {r.unit}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {r.threshold} {r.unit}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-amber-700">
                    {r.shortfall} {r.unit}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 border-t-2 border-slate-300 bg-slate-100 font-extrabold text-slate-900">
              <tr>
                <td className="px-4 py-3">GRAND TOTAL ({lowStockRows.length} Low-Stock SKUs)</td>
                <td colSpan={3} />
                <td className="px-4 py-3 text-right text-amber-800">
                  {round2(lowStockRows.reduce((s, r) => s + r.shortfall, 0))} units short
                </td>
              </tr>
            </tfoot>
          </table>
        )}

        {reportTab === 'gst' && (
          <table className="w-full min-w-[480px] text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 font-semibold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">GST Slab</th>
                <th className="px-4 py-3 text-right">Taxable Value</th>
                <th className="px-4 py-3 text-right">CGST</th>
                <th className="px-4 py-3 text-right">SGST</th>
                <th className="px-4 py-3 text-right">Total GST</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {gstRows.map((r) => (
                <tr key={r.rate} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-bold">{r.rate}% GST</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.taxable, sym)}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.cgst, sym)}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(r.sgst, sym)}</td>
                  <td className="px-4 py-3 text-right font-extrabold text-indigo-700">
                    {formatCurrency(r.totalTax, sym)}
                  </td>
                </tr>
              ))}
              {gstRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    No GST records in {activeRange.label}.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="sticky bottom-0 border-t-2 border-slate-300 bg-slate-100 font-extrabold text-slate-900">
              <tr>
                <td className="px-4 py-3">GRAND TOTAL</td>
                <td className="px-4 py-3 text-right">{formatCurrency(gstTotals.taxable, sym)}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(gstTotals.cgst, sym)}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(gstTotals.sgst, sym)}</td>
                <td className="px-4 py-3 text-right text-sm text-indigo-700">
                  {formatCurrency(gstTotals.totalTax, sym)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>

      {/* Printable A4 PDF Portal */}
      {pdfPayload &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="print-only print-a4 bg-white text-black p-6 text-xs">
            <div className="flex justify-between border-b-2 border-black pb-3 mb-4">
              <div>
                <h1 className="text-lg font-extrabold uppercase">{settings.storeName}</h1>
                {settings.storeAddress && <p>{settings.storeAddress}</p>}
                <p>
                  {settings.storePhone ? `Ph: ${settings.storePhone} ` : ''}
                  {settings.storeGstin ? `| GSTIN: ${settings.storeGstin}` : ''}
                </p>
              </div>
              <div className="text-right">
                <h2 className="text-base font-bold uppercase">{pdfPayload.title}</h2>
                {showDateFilter && <div>Period: {activeRange.label}</div>}
                <div>Generated: {formatDateTime(new Date().toISOString())}</div>
              </div>
            </div>

            <table className="w-full border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-slate-100">
                  {pdfPayload.headers.map((h, i) => (
                    <th key={i} className="border border-slate-400 px-2 py-1.5 text-left font-bold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pdfPayload.rows.map((r, rIdx) => (
                  <tr key={rIdx}>
                    {r.map((cell, cIdx) => (
                      <td key={cIdx} className="border border-slate-300 px-2 py-1">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-extrabold">
                  {pdfPayload.totalRow.map((cell, cIdx) => (
                    <td key={cIdx} className="border border-slate-400 px-2 py-1.5">
                      {cell}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>,
          document.body
        )}

      <PinOverrideModal
        isOpen={pinModalOpen}
        title="Admin Password Required for Profit Report"
        message="Cost prices and profit margins are restricted to Admin/Owner. Enter Admin password to unlock."
        onCancel={() => setPinModalOpen(false)}
        onSuccess={() => {
          setPinModalOpen(false);
          setProfitUnlocked(true);
          setReportTab('profit');
        }}
      />
    </div>
  );
}
