import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, Download, Lock, TrendingUp, AlertTriangle, PackageX, Receipt } from 'lucide-react';
import { db } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { exportToCsv, formatCurrency, formatDate } from '../../utils/formatters';
import { round2 } from '../../utils/posCalculations';
import PinOverrideModal from '../common/PinOverrideModal';

export default function ReportsView() {
  const { isAdmin, settings } = useApp();
  const [reportTab, setReportTab] = useState('sales'); // 'sales' | 'profit' | 'dead' | 'low' | 'gst'
  const [salesGranularity, setSalesGranularity] = useState('daily'); // 'daily' | 'monthly'
  const [deadDays, setDeadDays] = useState(Number(settings.deadStockDays || 30));
  const [profitUnlocked, setProfitUnlocked] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);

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

  // 1. Daily / Monthly Sales Report
  const salesRows = useMemo(() => {
    const map = new Map();
    for (const s of sales) {
      const period =
        salesGranularity === 'daily'
          ? (s.createdAt || '').slice(0, 10)
          : (s.createdAt || '').slice(0, 7);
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
        if (p.mode === 'Cash') row.cash = round2(row.cash + Math.max(0, Number(p.amount) - Number(s.changeGiven || 0)));
        else if (p.mode === 'Khata') row.khata = round2(row.khata + Number(p.amount));
        else row.digital = round2(row.digital + Number(p.amount));
      }
    }
    return Array.from(map.values()).sort((a, b) => b.period.localeCompare(a.period));
  }, [sales, salesGranularity]);

  // 2. Item-wise Profit Margin
  const profitRows = useMemo(() => {
    const map = new Map();
    for (const s of sales) {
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
        const rev =
          Number(it.qty) > 0 ? (Number(it.lineTotal) / Number(it.qty)) * netQty : 0;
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
      .sort((a, b) => b.profit - a.profit);
  }, [sales]);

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
          stock: v.stock,
          unit: p?.baseUnit || 'Pcs',
          stockValue: round2(Number(v.stock) * Number(v.costPrice || 0)),
          lastSold: lastTs ? formatDate(new Date(lastTs).toISOString()) : 'Never Sold',
        };
      });
  }, [variants, productMap, sales, deadDays]);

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
      .filter((r) => r.stock <= r.threshold);
  }, [variants, productMap]);

  // 5. Tax / GST Summary
  const gstRows = useMemo(() => {
    const map = new Map();
    for (const s of sales) {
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
      .sort((a, b) => a.rate - b.rate);
  }, [sales]);

  const handleOpenProfitTab = () => {
    if (!isAdmin && !profitUnlocked) {
      setPinModalOpen(true);
      return;
    }
    setReportTab('profit');
  };

  const handleExportCurrentCsv = () => {
    if (reportTab === 'sales') {
      exportToCsv(
        `OmniPOS_Sales_${salesGranularity}.csv`,
        ['Period', 'Invoices', 'Revenue', 'GST Tax', 'Discounts', 'Cash', 'Digital', 'Khata'],
        salesRows.map((r) => [
          r.period,
          r.invoices,
          r.revenue,
          r.tax,
          r.discounts,
          r.cash,
          r.digital,
          r.khata,
        ])
      );
    } else if (reportTab === 'profit') {
      exportToCsv(
        'OmniPOS_Item_Profit_Margin.csv',
        ['Item', 'Variant', 'Base Qty Sold', 'Revenue', 'Cost', 'Gross Profit', 'Margin %'],
        profitRows.map((r) => [
          r.name,
          r.variantName,
          r.qtySold,
          r.revenue,
          r.cost,
          r.profit,
          r.marginPct,
        ])
      );
    } else if (reportTab === 'dead') {
      exportToCsv(
        `OmniPOS_Dead_Stock_${deadDays}d.csv`,
        ['Item', 'Variant', 'SKU', 'Stock', 'Unit', 'Cost Value', 'Last Sold'],
        deadStockRows.map((r) => [
          r.name,
          r.variantName,
          r.sku,
          r.stock,
          r.unit,
          r.stockValue,
          r.lastSold,
        ])
      );
    } else if (reportTab === 'low') {
      exportToCsv(
        'OmniPOS_Low_Stock.csv',
        ['Item', 'Variant', 'SKU', 'Current Stock', 'Min Threshold', 'Shortfall', 'Unit'],
        lowStockRows.map((r) => [
          r.name,
          r.variantName,
          r.sku,
          r.stock,
          r.threshold,
          r.shortfall,
          r.unit,
        ])
      );
    } else if (reportTab === 'gst') {
      exportToCsv(
        'OmniPOS_GST_Summary.csv',
        ['GST Slab %', 'Taxable Value', 'CGST', 'SGST', 'Total Tax'],
        gstRows.map((r) => [r.rate, r.taxable, r.cgst, r.sgst, r.totalTax])
      );
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setReportTab('sales')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'sales' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <BarChart3 className="h-4 w-4" /> Daily / Monthly Sales
          </button>
          <button
            onClick={handleOpenProfitTab}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'profit' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {!isAdmin && !profitUnlocked ? <Lock className="h-3.5 w-3.5" /> : <TrendingUp className="h-4 w-4" />}
            Item Profit Margin
          </button>
          <button
            onClick={() => setReportTab('dead')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'dead' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <PackageX className="h-4 w-4" /> Dead Stock
          </button>
          <button
            onClick={() => setReportTab('low')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'low' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <AlertTriangle className="h-4 w-4" /> Low Stock ({lowStockRows.length})
          </button>
          <button
            onClick={() => setReportTab('gst')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              reportTab === 'gst' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <Receipt className="h-4 w-4" /> Tax / GST Summary
          </button>
        </div>

        <button
          onClick={handleExportCurrentCsv}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
        >
          <Download className="h-4 w-4" /> Export CSV
        </button>
      </div>

      {/* Report Specific Filters */}
      {reportTab === 'sales' && (
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSalesGranularity('daily')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              salesGranularity === 'daily' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200'
            }`}
          >
            Daily View
          </button>
          <button
            onClick={() => setSalesGranularity('monthly')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              salesGranularity === 'monthly' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200'
            }`}
          >
            Monthly View
          </button>
        </div>
      )}

      {reportTab === 'dead' && (
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-slate-700">Unsold for at least (days):</span>
          <input
            type="number"
            min="1"
            value={deadDays}
            onChange={(e) => setDeadDays(Number(e.target.value || 1))}
            className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold"
          />
        </div>
      )}

      {/* Report Table */}
      <div className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        {reportTab === 'sales' && (
          <table className="w-full text-left text-xs">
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
            </tbody>
          </table>
        )}

        {reportTab === 'profit' && (
          <table className="w-full text-left text-xs">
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
            </tbody>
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
          </table>
        )}

        {reportTab === 'gst' && (
          <table className="w-full text-left text-xs">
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
            </tbody>
          </table>
        )}
      </div>

      <PinOverrideModal
        isOpen={pinModalOpen}
        title="Admin PIN Required for Profit Report"
        message="Cost prices and profit margins are restricted to Admin/Owner. Enter Admin PIN to unlock."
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
