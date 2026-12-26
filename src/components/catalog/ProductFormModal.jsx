import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, Sparkles, Tag, Layers, Scale } from 'lucide-react';
import { db, generateId } from '../../db/db';
import { useApp } from '../../context/AppContext';

const BASE_UNITS = ['Pcs', 'Kg', 'Gram', 'Litre', 'Meter', 'Box', 'Dozen'];
const TAX_SLABS = [0, 5, 12, 18, 28];

function makeRandomBarcode() {
  const base = '290' + String(Math.floor(100000000 + Math.random() * 899999999));
  return base;
}

function emptyVariant(index = 0) {
  return {
    id: generateId('var'),
    variantName: index === 0 ? 'Standard' : '',
    attributesText: '', // e.g. "Size: M, Color: Navy"
    sku: `SKU-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    barcode: makeRandomBarcode(),
    extraBarcodesText: '',
    costPrice: 0,
    retailPrice: 0,
    wholesalePrice: 0,
    vipPrice: 0,
    stock: 0,
    minStockThreshold: 5,
    isNew: true,
  };
}

function parseAttributesText(text) {
  const obj = {};
  if (!text) return obj;
  for (const part of text.split(',')) {
    const [k, ...rest] = part.split(':');
    if (k && rest.length > 0) {
      obj[k.trim()] = rest.join(':').trim();
    }
  }
  return obj;
}

function formatAttributesText(obj) {
  if (!obj || typeof obj !== 'object') return '';
  return Object.entries(obj)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');
}

export default function ProductFormModal({ isOpen, onClose, editProduct = null, existingCategories = [] }) {
  const { isAdmin, addToast, settings } = useApp();

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [categories, setCategories] = useState([]);
  const [tagInput, setTagInput] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [taxRate, setTaxRate] = useState(5);
  const [taxMode, setTaxMode] = useState('inclusive');
  const [baseUnit, setBaseUnit] = useState('Pcs');
  const [uomConversions, setUomConversions] = useState([{ unit: 'Pcs', factor: 1, isDefaultSale: true }]);
  const [trackBatchExpiry, setTrackBatchExpiry] = useState(false);
  const [trackSerial, setTrackSerial] = useState(false);
  const [minStockThreshold, setMinStockThreshold] = useState(5);
  const [customMetadata, setCustomMetadata] = useState([]);
  const [variants, setVariants] = useState([emptyVariant(0)]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editProduct) {
      setName(editProduct.name || '');
      setBrand(editProduct.brand || '');
      setCategories(editProduct.categories || []);
      setHsnCode(editProduct.hsnCode || '');
      setTaxRate(Number(editProduct.taxRate ?? 0));
      setTaxMode(editProduct.taxMode || 'inclusive');
      setBaseUnit(editProduct.baseUnit || 'Pcs');
      setUomConversions(
        editProduct.uomConversions?.length
          ? editProduct.uomConversions
          : [{ unit: editProduct.baseUnit || 'Pcs', factor: 1, isDefaultSale: true }]
      );
      setTrackBatchExpiry(Boolean(editProduct.trackBatchExpiry));
      setTrackSerial(Boolean(editProduct.trackSerial));
      setMinStockThreshold(Number(editProduct.minStockThreshold ?? 5));
      setCustomMetadata(editProduct.customMetadata || []);

      db.variants
        .where('productId')
        .equals(editProduct.id)
        .toArray()
        .then((vars) => {
          if (vars.length > 0) {
            setVariants(
              vars.map((v) => ({
                ...v,
                attributesText: formatAttributesText(v.attributes),
                extraBarcodesText: (v.extraBarcodes || []).join(', '),
                isNew: false,
              }))
            );
          } else {
            setVariants([emptyVariant(0)]);
          }
        });
    } else {
      setName('');
      setBrand('');
      setCategories([]);
      setTagInput('');
      setHsnCode('');
      setTaxRate(0);
      setTaxMode('inclusive');
      setBaseUnit('Pcs');
      setUomConversions([{ unit: 'Pcs', factor: 1, isDefaultSale: true }]);
      setTrackBatchExpiry(false);
      setTrackSerial(false);
      setMinStockThreshold(5);
      setCustomMetadata([]);
      setVariants([emptyVariant(0)]);
    }
  }, [isOpen, editProduct]);

  if (!isOpen) return null;

  const handleBaseUnitChange = (newBase) => {
    setBaseUnit(newBase);
    setUomConversions((prev) => {
      const rest = prev.filter((u) => u.unit !== baseUnit && u.unit !== newBase);
      return [{ unit: newBase, factor: 1, isDefaultSale: true }, ...rest];
    });
  };

  const addCategoryTag = (tag) => {
    const clean = tag.trim();
    if (!clean || categories.includes(clean)) return;
    setCategories((prev) => [...prev, clean]);
    setTagInput('');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      addToast('Product name is required.', 'error');
      return;
    }
    if (variants.length === 0) {
      addToast('At least one variant/SKU is required.', 'error');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const productId = editProduct?.id || generateId('prod');

      const productDoc = {
        id: productId,
        name: name.trim(),
        categories: categories.length ? categories : ['Uncategorized'],
        brand: brand.trim(),
        hsnCode: hsnCode.trim(),
        taxRate: Number(taxRate || 0),
        taxMode,
        baseUnit,
        uomConversions: uomConversions
          .filter((u) => u.unit && Number(u.factor) > 0)
          .map((u) => ({
            unit: u.unit.trim(),
            factor: Number(u.factor),
            isDefaultSale: u.unit === baseUnit,
          })),
        trackBatchExpiry,
        trackSerial,
        customMetadata: customMetadata
          .filter((m) => m.key.trim() && m.value.trim())
          .map((m) => ({ key: m.key.trim(), value: m.value.trim() })),
        minStockThreshold: Number(minStockThreshold || 0),
        isActive: true,
        createdAt: editProduct?.createdAt || now,
        updatedAt: now,
      };

      const variantDocs = variants.map((v, idx) => ({
        id: v.id || generateId('var'),
        productId,
        variantName: v.variantName.trim() || `Variant ${idx + 1}`,
        attributes: parseAttributesText(v.attributesText),
        sku: v.sku.trim() || `SKU-${Date.now().toString(36).toUpperCase()}`,
        barcode: v.barcode.trim() || makeRandomBarcode(),
        extraBarcodes: (v.extraBarcodesText || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        costPrice: Number(v.costPrice || 0),
        retailPrice: Number(v.retailPrice || 0),
        wholesalePrice: Number(v.wholesalePrice || 0),
        vipPrice: Number(v.vipPrice || 0),
        stock: Number(v.stock || 0),
        minStockThreshold: Number(v.minStockThreshold ?? minStockThreshold ?? 5),
        updatedAt: now,
      }));

      await db.transaction('rw', [db.products, db.variants], async () => {
        await db.products.put(productDoc);
        if (editProduct) {
          const oldVars = await db.variants.where('productId').equals(productId).toArray();
          const keptIds = new Set(variantDocs.map((v) => v.id));
          for (const old of oldVars) {
            if (!keptIds.has(old.id)) {
              await db.variants.delete(old.id);
            }
          }
        }
        await db.variants.bulkPut(variantDocs);
      });

      addToast(editProduct ? 'Product updated successfully.' : 'Product created successfully.', 'success');
      onClose();
    } catch (err) {
      addToast(`Failed to save product: ${err.message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 backdrop-blur-xs">
      <div className="animate-modal-pop flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {editProduct ? 'Edit Product & Variants' : 'Add New Catalog Item'}
            </h2>
            <p className="text-xs text-slate-500">
              Category-agnostic: attach any tags, variants, UoM conversions, and custom metadata.
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Basic Info & Dynamic Category Tags */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Product Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Basmati Rice, Oxford Shirt, Copper Cable, Paracetamol..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Brand / Make</label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Optional brand"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Flexible Tag Categories */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Tag className="h-3.5 w-3.5 text-indigo-600" />
              <span>Category Tags (Flexible Labels — Zero Hardcoded Industry Logic)</span>
            </div>
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {categories.map((cat) => (
                <span
                  key={cat}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-800"
                >
                  {cat}
                  <button
                    type="button"
                    onClick={() => setCategories((prev) => prev.filter((c) => c !== cat))}
                    className="hover:text-rose-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCategoryTag(tagInput);
                  }
                }}
                placeholder="Type a tag (e.g., Grocery, Apparel, Hardware, Pharmacy) and press Enter"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => addCategoryTag(tagInput)}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
              >
                Add Tag
              </button>
            </div>
            {existingCategories.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Quick pick:</span>
                {existingCategories
                  .filter((c) => !categories.includes(c))
                  .slice(0, 10)
                  .map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => addCategoryTag(c)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                    >
                      + {c}
                    </button>
                  ))}
              </div>
            )}
          </div>

          {/* Tax & Tracking Options */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">HSN / SAC Code</label>
              <input
                type="text"
                value={hsnCode}
                onChange={(e) => setHsnCode(e.target.value)}
                placeholder="e.g., 1006"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tax / GST Slab (%)</label>
              <div className="flex gap-1">
                <select
                  value={TAX_SLABS.includes(Number(taxRate)) ? Number(taxRate) : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setTaxRate(Number(e.target.value));
                  }}
                  className="w-24 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                >
                  {TAX_SLABS.map((s) => (
                    <option key={s} value={s}>
                      {s}%
                    </option>
                  ))}
                  <option value="custom">Custom</option>
                </select>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={taxRate}
                  onChange={(e) => setTaxRate(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tax Mode</label>
              <select
                value={taxMode}
                onChange={(e) => setTaxMode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="inclusive">Tax-Inclusive</option>
                <option value="exclusive">Tax-Exclusive</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Default Low-Stock Alert</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={minStockThreshold}
                onChange={(e) => setMinStockThreshold(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Batch/Expiry & Serial Toggles */}
          <div className="flex flex-wrap gap-6 rounded-xl border border-slate-200 p-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={trackBatchExpiry}
                onChange={(e) => setTrackBatchExpiry(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>Track Batch & Expiry Dates (FEFO)</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={trackSerial}
                onChange={(e) => setTrackSerial(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>Track Unique Serial / IMEI Numbers</span>
            </label>
          </div>

          {/* Multi-Unit of Measurement */}
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Scale className="h-4 w-4 text-indigo-600" />
                <span>Multi-Unit of Measurement (UoM) & Conversion Rates</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Base Stock Unit:</span>
                <select
                  value={baseUnit}
                  onChange={(e) => handleBaseUnitChange(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold"
                >
                  {BASE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setUomConversions((prev) => [...prev, { unit: 'Box', factor: 12 }])
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Unit
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {uomConversions.map((conv, idx) => (
                <div key={idx} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500 w-6">1</span>
                  <select
                    value={conv.unit}
                    disabled={idx === 0}
                    onChange={(e) => {
                      const val = e.target.value;
                      setUomConversions((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, unit: val } : c))
                      );
                    }}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-100"
                  >
                    {BASE_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  <span className="text-slate-500">=</span>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    disabled={idx === 0}
                    value={conv.factor}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setUomConversions((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, factor: val } : c))
                      );
                    }}
                    className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-100"
                  />
                  <span className="font-medium text-slate-700">{baseUnit} (Base Unit)</span>
                  {idx > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setUomConversions((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1 text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Custom Key-Value Metadata */}
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Custom Key-Value Metadata (e.g., Salt: Paracetamol, Warranty: 1 Year, Gauge: 14mm)
              </span>
              <button
                type="button"
                onClick={() => setCustomMetadata((prev) => [...prev, { key: '', value: '' }])}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
              >
                <Plus className="h-3.5 w-3.5" /> Add Field
              </button>
            </div>
            {customMetadata.length === 0 ? (
              <p className="text-xs text-slate-400">No custom metadata fields added.</p>
            ) : (
              <div className="space-y-2">
                {customMetadata.map((m, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      type="text"
                      value={m.key}
                      onChange={(e) =>
                        setCustomMetadata((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item))
                        )
                      }
                      placeholder="Field name (e.g. Salt)"
                      className="w-1/3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={m.value}
                      onChange={(e) =>
                        setCustomMetadata((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item))
                        )
                      }
                      placeholder="Value (e.g. Paracetamol 650mg)"
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCustomMetadata((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1.5 text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Variants & Pricing */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                <Layers className="h-4 w-4 text-indigo-600" />
                <span>Variants, Barcodes & Multi-Tier Pricing ({variants.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setVariants((prev) => [...prev, emptyVariant(prev.length)])}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Variant
              </button>
            </div>

            {variants.map((v, idx) => (
              <div key={v.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-700">Variant #{idx + 1}</span>
                  {variants.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Variant Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={v.variantName}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, variantName: e.target.value } : item
                          )
                        )
                      }
                      placeholder="e.g., M / Navy or Standard"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Attributes (Key: Value, ...)
                    </label>
                    <input
                      type="text"
                      value={v.attributesText}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, attributesText: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Size: M, Color: Navy"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">SKU *</label>
                    <input
                      type="text"
                      required
                      value={v.sku}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, sku: e.target.value } : item))
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Primary Barcode
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={v.barcode}
                        onChange={(e) =>
                          setVariants((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, barcode: e.target.value } : item
                            )
                          )
                        }
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setVariants((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, barcode: makeRandomBarcode() } : item
                            )
                          )
                        }
                        title="Generate Custom Barcode"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-indigo-600" /> Gen
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Extra / Alternate Barcodes (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={v.extraBarcodesText}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, extraBarcodesText: e.target.value } : item
                          )
                        )
                      }
                      placeholder="e.g. 89012345, SHORTCODE"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                  {isAdmin && (
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Cost ({settings.currencySymbol})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={v.costPrice}
                        onChange={(e) =>
                          setVariants((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, costPrice: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Retail Price * ({settings.currencySymbol})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={v.retailPrice}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, retailPrice: Number(e.target.value) } : item
                          )
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Wholesale ({settings.currencySymbol})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={v.wholesalePrice}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, wholesalePrice: Number(e.target.value) } : item
                          )
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      VIP Price ({settings.currencySymbol})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={v.vipPrice}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, vipPrice: Number(e.target.value) } : item
                          )
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Stock ({baseUnit})
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={v.stock}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, stock: Number(e.target.value) } : item
                          )
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Min Alert
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={v.minStockThreshold}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, minStockThreshold: Number(e.target.value) }
                              : item
                          )
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </form>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-4 sm:px-6 py-3.5 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : editProduct ? 'Save Changes' : 'Create Product'}
          </button>
        </div>
      </div>
    </div>
  );
}
