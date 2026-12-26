import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Plus,
  Search,
  AlertTriangle,
  Barcode,
  Edit3,
  Trash2,
  ClipboardList,
  Clock,
  Cpu,
  Package,
  SlidersHorizontal,
} from 'lucide-react';
import { db } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { daysUntil, formatCurrency, formatDate, formatDateTime } from '../../utils/formatters';
import ProductFormModal from './ProductFormModal';
import BarcodePrintModal from './BarcodePrintModal';
import StockAdjustmentModal from './StockAdjustmentModal';
import PinOverrideModal from '../common/PinOverrideModal';

export default function InventoryView() {
  const { isAdmin, settings, addToast } = useApp();
  const [subTab, setSubTab] = useState('catalog'); // 'catalog' | 'batches' | 'serials' | 'adjustments'
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editProduct, setEditProduct] = useState(null);
  const [barcodeItem, setBarcodeItem] = useState(null);
  const [adjustItem, setAdjustItem] = useState(null);
  const [pinAction, setPinAction] = useState(null);

  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const variants = useLiveQuery(() => db.variants.toArray(), [], []);
  const batches = useLiveQuery(() => db.batches.toArray(), [], []);
  const serials = useLiveQuery(() => db.serials.toArray(), [], []);
  const adjustments = useLiveQuery(
    () => db.stockAdjustments.orderBy('createdAt').reverse().limit(200).toArray(),
    [],
    []
  );

  const productMap = useMemo(() => {
    const map = new Map();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const variantMap = useMemo(() => {
    const map = new Map();
    for (const v of variants) map.set(v.id, v);
    return map;
  }, [variants]);

  const allCategories = useMemo(() => {
    const set = new Set();
    for (const p of products) {
      for (const c of p.categories || []) set.add(c);
    }
    return Array.from(set).sort();
  }, [products]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return variants
      .map((v) => ({ product: productMap.get(v.productId), variant: v }))
      .filter(({ product, variant }) => {
        if (!product) return false;
        if (selectedCategory !== 'ALL' && !(product.categories || []).includes(selectedCategory)) {
          return false;
        }
        const threshold = Number(variant.minStockThreshold ?? product.minStockThreshold ?? 5);
        if (lowStockOnly && Number(variant.stock) > threshold) return false;
        if (!q) return true;
        return (
          product.name.toLowerCase().includes(q) ||
          (product.brand || '').toLowerCase().includes(q) ||
          (variant.variantName || '').toLowerCase().includes(q) ||
          (variant.sku || '').toLowerCase().includes(q) ||
          (variant.barcode || '').toLowerCase().includes(q) ||
          (product.categories || []).some((c) => c.toLowerCase().includes(q)) ||
          (product.customMetadata || []).some(
            (m) => m.key.toLowerCase().includes(q) || m.value.toLowerCase().includes(q)
          )
        );
      });
  }, [variants, productMap, search, selectedCategory, lowStockOnly]);

  const lowStockCount = useMemo(() => {
    return variants.filter((v) => {
      const p = productMap.get(v.productId);
      const threshold = Number(v.minStockThreshold ?? p?.minStockThreshold ?? 5);
      return Number(v.stock) <= threshold;
    }).length;
  }, [variants, productMap]);

  const expiringBatches = useMemo(() => {
    return batches
      .filter((b) => Number(b.quantity) > 0)
      .sort((a, b) => (a.expiryDate || '9999-12-31').localeCompare(b.expiryDate || '9999-12-31'));
  }, [batches]);

  const expiringSoonCount = useMemo(() => {
    return expiringBatches.filter((b) => {
      const d = daysUntil(b.expiryDate);
      return d !== null && d <= 30;
    }).length;
  }, [expiringBatches]);

  const executeDeleteProduct = async (product) => {
    await db.transaction('rw', [db.products, db.variants, db.batches, db.serials], async () => {
      await db.products.delete(product.id);
      await db.variants.where('productId').equals(product.id).delete();
      await db.batches.where('productId').equals(product.id).delete();
      await db.serials.where('productId').equals(product.id).delete();
    });
    addToast(`Deleted "${product.name}" and its variants.`, 'info');
  };

  const handleDeleteProduct = (product) => {
    if (!isAdmin) {
      setPinAction({
        title: 'Admin PIN Required to Delete Product',
        message: `Cashiers cannot delete stock or catalog items. Enter Admin PIN to remove "${product.name}".`,
        run: () => executeDeleteProduct(product),
      });
      return;
    }
    if (window.confirm(`Delete "${product.name}" and all its variants?`)) {
      executeDeleteProduct(product);
    }
  };

  const handleOpenAdjustment = (item) => {
    if (!isAdmin) {
      setPinAction({
        title: 'Admin PIN Required for Stock Adjustment',
        message: 'Enter Admin PIN to adjust inventory stock levels.',
        run: () => setAdjustItem(item),
      });
      return;
    }
    setAdjustItem(item);
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Header & Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
        <div className="flex w-full sm:w-auto items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            onClick={() => setSubTab('catalog')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'catalog'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Package className="h-4 w-4" /> Catalog & Stock ({variants.length})
          </button>
          <button
            onClick={() => setSubTab('batches')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'batches'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Clock className="h-4 w-4" /> Batches & FEFO Expiry
            {expiringSoonCount > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                {expiringSoonCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setSubTab('serials')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'serials'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Cpu className="h-4 w-4" /> Serial / IMEI ({serials.length})
          </button>
          <button
            onClick={() => setSubTab('adjustments')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'adjustments'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ClipboardList className="h-4 w-4" /> Audit Logs ({adjustments.length})
          </button>
        </div>

        <button
          onClick={() => {
            setEditProduct(null);
            setFormOpen(true);
          }}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" /> Add Product
        </button>
      </div>

      {subTab === 'catalog' && (
        <>
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, tag, SKU, barcode, or custom metadata (e.g., Salt, Gauge)..."
                className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700"
            >
              <option value="ALL">All Category Tags</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              onClick={() => setLowStockOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                lowStockOnly
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Low Stock ({lowStockCount})
            </button>
          </div>

          {/* Mobile Cards (< md) */}
          <div className="md:hidden flex-1 overflow-y-auto space-y-2.5 pb-1">
            {rows.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-400">
                No matching catalog items found.
              </div>
            ) : (
              rows.map(({ product, variant }) => {
                const threshold = Number(
                  variant.minStockThreshold ?? product.minStockThreshold ?? 5
                );
                const isLow = Number(variant.stock) <= threshold;
                return (
                  <div
                    key={variant.id}
                    className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {product.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {variant.variantName}
                          {product.brand ? ` • ${product.brand}` : ''}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-lg px-2 py-1 text-xs font-bold ${
                          isLow ? 'bg-rose-100 text-rose-700' : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {variant.stock} {product.baseUnit}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {(product.categories || []).map((cat) => (
                        <span
                          key={cat}
                          className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700"
                        >
                          {cat}
                        </span>
                      ))}
                      <span className="font-mono text-slate-500">SKU: {variant.sku}</span>
                      <span className="text-slate-500">GST {product.taxRate}%</span>
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                      <div className="text-xs">
                        <span className="font-extrabold text-indigo-700">
                          {formatCurrency(variant.retailPrice, settings.currencySymbol)}
                        </span>
                        {isAdmin && (
                          <span className="ml-2 text-slate-500">
                            Cost: {formatCurrency(variant.costPrice, settings.currencySymbol)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setBarcodeItem({ product, variant })}
                          title="Print Barcode"
                          className="rounded-lg bg-slate-100 p-2 text-slate-700 hover:text-indigo-600"
                        >
                          <Barcode className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleOpenAdjustment({ product, variant })}
                          title="Adjust Stock"
                          className="rounded-lg bg-slate-100 p-2 text-slate-700 hover:text-amber-600"
                        >
                          <SlidersHorizontal className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => {
                            setEditProduct(product);
                            setFormOpen(true);
                          }}
                          title="Edit Product"
                          className="rounded-lg bg-slate-100 p-2 text-slate-700 hover:text-indigo-600"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteProduct(product)}
                          title="Delete Product"
                          className="rounded-lg bg-rose-50 p-2 text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Tablet / Desktop Catalog Table (>= md) */}
          <div className="hidden md:block flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Item & Metadata</th>
                  <th className="px-4 py-3">Category Tags</th>
                  <th className="px-4 py-3">SKU / Barcode</th>
                  <th className="px-4 py-3">Tax / UoM</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Cost</th>}
                  <th className="px-4 py-3 text-right">Retail / WHS / VIP</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 8 : 7} className="px-4 py-12 text-center text-slate-400">
                      No matching catalog items found.
                    </td>
                  </tr>
                ) : (
                  rows.map(({ product, variant }) => {
                    const threshold = Number(
                      variant.minStockThreshold ?? product.minStockThreshold ?? 5
                    );
                    const isLow = Number(variant.stock) <= threshold;
                    return (
                      <tr key={variant.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{product.name}</div>
                          <div className="text-xs text-slate-500">
                            {variant.variantName}
                            {product.brand ? ` • ${product.brand}` : ''}
                            {product.trackBatchExpiry && (
                              <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                FEFO
                              </span>
                            )}
                            {product.trackSerial && (
                              <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                                Serial
                              </span>
                            )}
                          </div>
                          {product.customMetadata?.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {product.customMetadata.map((m, idx) => (
                                <span
                                  key={idx}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600"
                                >
                                  {m.key}: <b>{m.value}</b>
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {(product.categories || []).map((cat) => (
                              <span
                                key={cat}
                                className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700"
                              >
                                {cat}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          <div>{variant.sku}</div>
                          <div className="text-[11px] text-slate-400">{variant.barcode}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <div>
                            GST {product.taxRate}% ({product.taxMode === 'inclusive' ? 'Incl' : 'Excl'})
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {(product.uomConversions || [])
                              .map((u) => (u.factor === 1 ? u.unit : `${u.unit}=${u.factor}${product.baseUnit}`))
                              .join(', ')}
                          </div>
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-right text-xs font-medium text-slate-600">
                            {formatCurrency(variant.costPrice, settings.currencySymbol)}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right text-xs">
                          <div className="font-bold text-slate-900">
                            {formatCurrency(variant.retailPrice, settings.currencySymbol)}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {formatCurrency(variant.wholesalePrice, settings.currencySymbol)} /{' '}
                            {formatCurrency(variant.vipPrice, settings.currencySymbol)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ${
                              isLow
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {variant.stock} {product.baseUnit}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => setBarcodeItem({ product, variant })}
                              title="Print Barcode Labels"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                            >
                              <Barcode className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleOpenAdjustment({ product, variant })}
                              title="Adjust Stock"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-amber-600"
                            >
                              <SlidersHorizontal className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => {
                                setEditProduct(product);
                                setFormOpen(true);
                              }}
                              title="Edit Product"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteProduct(product)}
                              title="Delete Product"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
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
        </>
      )}

      {subTab === 'batches' && (
        <div className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">FEFO Priority</th>
                <th className="px-4 py-3">Product / Variant</th>
                <th className="px-4 py-3">Batch #</th>
                <th className="px-4 py-3">Expiry Date</th>
                <th className="px-4 py-3 text-right">Remaining Qty</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expiringBatches.map((b, idx) => {
                const p = productMap.get(b.productId);
                const v = variantMap.get(b.variantId);
                const days = daysUntil(b.expiryDate);
                const expired = days !== null && days < 0;
                const expiringSoon = days !== null && days >= 0 && days <= 30;
                return (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-xs font-bold text-slate-500">#{idx + 1}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{p?.name || 'Unknown'}</div>
                      <div className="text-xs text-slate-500">{v?.variantName}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{b.batchNumber}</td>
                    <td className="px-4 py-3 text-xs">{b.expiryDate ? formatDate(b.expiryDate) : 'No Expiry'}</td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {b.quantity} {p?.baseUnit}
                    </td>
                    <td className="px-4 py-3">
                      {expired ? (
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                          Expired ({Math.abs(days)}d ago)
                        </span>
                      ) : expiringSoon ? (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                          Expiring in {days}d (FEFO First)
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                          Fresh
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {expiringBatches.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                    No active batches recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'serials' && (
        <div className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Serial / IMEI</th>
                <th className="px-4 py-3">Product / Variant</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Recorded At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {serials.map((s) => {
                const p = productMap.get(s.productId);
                const v = variantMap.get(s.variantId);
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-slate-800">
                      {s.serialNumber}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{p?.name || 'Unknown'}</div>
                      <div className="text-xs text-slate-500">{v?.variantName}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          s.status === 'in_stock'
                            ? 'bg-emerald-100 text-emerald-800'
                            : s.status === 'sold'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {s.status.replace('_', ' ').toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(s.createdAt)}</td>
                  </tr>
                );
              })}
              {serials.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center text-slate-400">
                    No serial/IMEI tracked items yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'adjustments' && (
        <div className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Reason Code</th>
                <th className="px-4 py-3 text-right">Change</th>
                <th className="px-4 py-3 text-right">Before → After</th>
                <th className="px-4 py-3">User / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {adjustments.map((adj) => (
                <tr key={adj.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(adj.createdAt)}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{adj.productName}</div>
                    <div className="text-xs text-slate-500">{adj.variantName}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {adj.reasonCode}
                    </span>
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-bold text-xs ${
                      adj.adjustmentType === 'add' ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {adj.adjustmentType === 'add' ? '+' : '-'}
                    {adj.quantity}
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-mono text-slate-600">
                    {adj.previousStock} → {adj.newStock}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div className="font-medium">{adj.userName}</div>
                    {adj.notes && <div className="text-slate-400">{adj.notes}</div>}
                  </td>
                </tr>
              ))}
              {adjustments.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                    No stock adjustments logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <ProductFormModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        editProduct={editProduct}
        existingCategories={allCategories}
      />
      <BarcodePrintModal
        isOpen={Boolean(barcodeItem)}
        onClose={() => setBarcodeItem(null)}
        item={barcodeItem}
      />
      <StockAdjustmentModal
        isOpen={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        item={adjustItem}
      />
      <PinOverrideModal
        isOpen={Boolean(pinAction)}
        title={pinAction?.title}
        message={pinAction?.message}
        onCancel={() => setPinAction(null)}
        onSuccess={() => {
          const fn = pinAction?.run;
          setPinAction(null);
          fn?.();
        }}
      />
    </div>
  );
}
