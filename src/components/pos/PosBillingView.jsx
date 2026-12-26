import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  CreditCard,
  PauseCircle,
  PlayCircle,
  Plus,
  PlusCircle,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  UserCheck,
  X,
  Cpu,
  Zap,
} from 'lucide-react';
import { db, generateId, getOrCreateTerminalCode } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { formatCurrency } from '../../utils/formatters';
import { calculateCartTotals, getPriceForTier, round2 } from '../../utils/posCalculations';
import { completeSale } from '../../services/salesService';
import { useBarcodeWedge } from '../../hooks/useBarcodeWedge';
import BarcodeScannerModal from '../common/BarcodeScannerModal';
import PinOverrideModal from '../common/PinOverrideModal';
import InvoicePrintModal from './InvoicePrintModal';
import ReturnsModal from './ReturnsModal';

export default function PosBillingView() {
  const { activeUser, isAdmin, settings, addToast, setActiveTab } = useApp();
  const searchInputRef = useRef(null);

  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState('ALL');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);

  const [cart, setCart] = useState([]);
  const [priceTier, setPriceTier] = useState('retail');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [cartDiscountType, setCartDiscountType] = useState('flat');
  const [cartDiscountValue, setCartDiscountValue] = useState(0);
  const [billNotes, setBillNotes] = useState('');

  // Modals
  const [scannerOpen, setScannerOpen] = useState(false);
  const [customItemOpen, setCustomItemOpen] = useState(false);
  const [customItemForm, setCustomItemForm] = useState({
    name: '',
    price: '',
    qty: 1,
    unit: 'Pcs',
    taxRate: 0,
    taxMode: 'inclusive',
  });
  const [serialPickerIdx, setSerialPickerIdx] = useState(null);
  const [availableSerials, setAvailableSerials] = useState([]);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payments, setPayments] = useState([{ mode: 'Cash', amount: '' }]);
  const [processingSale, setProcessingSale] = useState(false);

  const [printSale, setPrintSale] = useState(null);
  const [returnsOpen, setReturnsOpen] = useState(false);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [pinAction, setPinAction] = useState(null);
  const [mobilePanel, setMobilePanel] = useState('catalog'); // 'catalog' | 'cart' for < lg screens

  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const variants = useLiveQuery(() => db.variants.toArray(), [], []);
  const customers = useLiveQuery(() => db.customers.toArray(), [], []);
  const heldCarts = useLiveQuery(() => db.heldCarts.orderBy('createdAt').reverse().toArray(), [], []);
  const salesCount = useLiveQuery(() => db.sales.count(), [], 0);

  const nextInvoicePreview = useMemo(() => {
    const prefix = settings.invoicePrefix || 'INV';
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const term = getOrCreateTerminalCode();
    return `${prefix}-${datePart}-${term}-${String(Number(salesCount || 0) + 1).padStart(4, '0')}`;
  }, [settings.invoicePrefix, salesCount]);

  const productMap = useMemo(() => {
    const m = new Map();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const allCategoryTags = useMemo(() => {
    const set = new Set();
    for (const p of products) {
      for (const c of p.categories || []) set.add(c);
    }
    return Array.from(set).sort();
  }, [products]);

  const catalogItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return variants
      .map((v) => ({ product: productMap.get(v.productId), variant: v }))
      .filter(({ product, variant }) => {
        if (!product || !product.isActive) return false;
        if (selectedTag !== 'ALL' && !(product.categories || []).includes(selectedTag)) {
          return false;
        }
        if (inStockOnly && Number(variant.stock || 0) <= 0) {
          return false;
        }
        if (!q) return true;
        return (
          product.name.toLowerCase().includes(q) ||
          (variant.variantName || '').toLowerCase().includes(q) ||
          (variant.sku || '').toLowerCase().includes(q) ||
          (variant.barcode || '').toLowerCase().includes(q) ||
          (variant.extraBarcodes || []).some((b) => b.toLowerCase().includes(q)) ||
          (product.categories || []).some((c) => c.toLowerCase().includes(q))
        );
      });
  }, [variants, productMap, search, selectedTag, inStockOnly]);

  const totals = useMemo(
    () => calculateCartTotals(cart, cartDiscountType, cartDiscountValue),
    [cart, cartDiscountType, cartDiscountValue]
  );

  const addVariantToCart = useCallback(
    (product, variant, tierOverride = null) => {
      const tier = tierOverride || priceTier;
      const basePrice = getPriceForTier(variant, tier);

      setCart((prev) => {
        const existingIdx = prev.findIndex(
          (it) => !it.isCustomItem && it.variantId === variant.id && it.unit === product.baseUnit
        );
        if (existingIdx >= 0 && !product.trackSerial) {
          const next = [...prev];
          next[existingIdx] = {
            ...next[existingIdx],
            qty: round2(Number(next[existingIdx].qty) + 1),
          };
          return next;
        }
        return [
          ...prev,
          {
            lineId: generateId('line'),
            productId: product.id,
            variantId: variant.id,
            name: product.name,
            variantName: variant.variantName,
            sku: variant.sku,
            barcode: variant.barcode,
            hsnCode: product.hsnCode || '',
            qty: 1,
            unit: product.baseUnit || 'Pcs',
            uomFactor: 1,
            uomConversions: product.uomConversions?.length
              ? product.uomConversions
              : [{ unit: product.baseUnit || 'Pcs', factor: 1 }],
            basePrices: {
              retail: Number(variant.retailPrice || 0),
              wholesale: Number(variant.wholesalePrice || 0),
              vip: Number(variant.vipPrice || 0),
            },
            unitPrice: basePrice,
            costPrice: Number(variant.costPrice || 0),
            taxRate: Number(product.taxRate || 0),
            taxMode: product.taxMode || 'inclusive',
            discountType: 'flat',
            discountValue: 0,
            trackBatchExpiry: Boolean(product.trackBatchExpiry),
            trackSerial: Boolean(product.trackSerial),
            serialNumbers: [],
            isCustomItem: false,
          },
        ];
      });
    },
    [priceTier]
  );

  const handleBarcodeMatch = useCallback(
    (code) => {
      const clean = String(code || '').trim().toLowerCase();
      if (!clean) return;
      const match = variants.find(
        (v) =>
          (v.barcode || '').toLowerCase() === clean ||
          (v.sku || '').toLowerCase() === clean ||
          (v.extraBarcodes || []).some((b) => b.toLowerCase() === clean)
      );
      if (match) {
        const prod = productMap.get(match.productId);
        if (prod) {
          addVariantToCart(prod, match);
          addToast(`Scanned: ${prod.name} (${match.variantName})`, 'success', 2000);
          setSearch('');
          return;
        }
      }
      addToast(`No item found for barcode "${code}"`, 'warning');
    },
    [variants, productMap, addVariantToCart, addToast]
  );

  useBarcodeWedge(handleBarcodeMatch, !checkoutOpen && !scannerOpen && !customItemOpen);

  // Switch tier across cart items
  const handleTierChange = (nextTier) => {
    setPriceTier(nextTier);
    setCart((prev) =>
      prev.map((it) => {
        if (it.isCustomItem || !it.basePrices) return it;
        const base =
          nextTier === 'wholesale' && it.basePrices.wholesale > 0
            ? it.basePrices.wholesale
            : nextTier === 'vip' && it.basePrices.vip > 0
            ? it.basePrices.vip
            : it.basePrices.retail;
        return { ...it, unitPrice: round2(base * Number(it.uomFactor || 1)) };
      })
    );
  };

  const handleCustomerSelect = (custId) => {
    setSelectedCustomerId(custId);
    const cust = customers.find((c) => c.id === custId);
    if (cust?.priceTier) {
      handleTierChange(cust.priceTier);
    }
  };

  const handleHoldCart = useCallback(async () => {
    if (cart.length === 0) {
      addToast('Add items to cart before holding.', 'warning');
      return;
    }
    const label =
      selectedCustomer?.name ||
      walkInName.trim() ||
      `Held Bill #${(heldCarts?.length || 0) + 1}`;
    await db.heldCarts.put({
      id: generateId('hold'),
      label,
      customerId: selectedCustomerId,
      walkInName: walkInName.trim(),
      walkInPhone: walkInPhone.trim(),
      priceTier,
      items: cart,
      cartDiscountType,
      cartDiscountValue,
      notes: billNotes,
      createdAt: new Date().toISOString(),
    });
    setCart([]);
    setSelectedCustomerId('');
    setWalkInName('');
    setWalkInPhone('');
    setCartDiscountValue(0);
    setBillNotes('');
    addToast(`Parked bill as "${label}"`, 'info');
  }, [cart, selectedCustomer, selectedCustomerId, walkInName, walkInPhone, heldCarts, priceTier, cartDiscountType, cartDiscountValue, billNotes, addToast]);

  const handleResumeHeldCart = async (hc) => {
    if (cart.length > 0) {
      await handleHoldCart();
    }
    setCart(hc.items || []);
    setSelectedCustomerId(hc.customerId || '');
    setWalkInName(hc.walkInName || '');
    setWalkInPhone(hc.walkInPhone || '');
    setPriceTier(hc.priceTier || 'retail');
    setCartDiscountType(hc.cartDiscountType || 'flat');
    setCartDiscountValue(Number(hc.cartDiscountValue || 0));
    setBillNotes(hc.notes || '');
    await db.heldCarts.delete(hc.id);
    setHeldModalOpen(false);
    addToast(`Resumed "${hc.label}"`, 'success');
  };

  const openCheckout = useCallback(() => {
    if (cart.length === 0) {
      addToast('Cart is empty.', 'warning');
      return;
    }
    setPayments([{ mode: 'Cash', amount: String(totals.grandTotal) }]);
    setCheckoutOpen(true);
  }, [cart.length, totals.grandTotal, addToast]);

  // Global keyboard shortcuts: F2 search, F4 hold, F8 checkout, Esc clear
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        handleHoldCart();
      } else if (e.key === 'F8') {
        e.preventDefault();
        openCheckout();
      } else if (e.key === 'Escape') {
        if (checkoutOpen) setCheckoutOpen(false);
        else if (scannerOpen) setScannerOpen(false);
        else if (customItemOpen) setCustomItemOpen(false);
        else if (returnsOpen) setReturnsOpen(false);
        else if (heldModalOpen) setHeldModalOpen(false);
        else if (serialPickerIdx !== null) setSerialPickerIdx(null);
        else setSearch('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleHoldCart,
    openCheckout,
    checkoutOpen,
    scannerOpen,
    customItemOpen,
    returnsOpen,
    heldModalOpen,
    serialPickerIdx,
  ]);

  const openSerialPicker = async (idx) => {
    const item = cart[idx];
    if (!item) return;
    const rows = await db.serials
      .where('variantId')
      .equals(item.variantId)
      .filter((s) => s.status === 'in_stock')
      .toArray();
    setAvailableSerials(rows);
    setSerialPickerIdx(idx);
  };

  const applyCartDiscountWithRbac = (nextType, nextVal) => {
    const maxPct = Number(settings.cashierMaxDiscountPercent ?? 10);
    const effectivePct =
      nextType === 'percent'
        ? Number(nextVal)
        : totals.subtotal > 0
        ? (Number(nextVal) / totals.subtotal) * 100
        : 0;

    if (!isAdmin && effectivePct > maxPct) {
      setPinAction({
        title: 'Admin PIN Required for High Discount',
        message: `Cashiers are limited to ${maxPct}% discount. Enter Admin PIN to apply ${effectivePct.toFixed(1)}%.`,
        run: () => {
          setCartDiscountType(nextType);
          setCartDiscountValue(nextVal);
        },
      });
      return;
    }
    setCartDiscountType(nextType);
    setCartDiscountValue(nextVal);
  };

  const applyItemDiscountWithRbac = (idx, nextType, nextVal) => {
    const item = cart[idx];
    if (!item) return;
    const maxPct = Number(settings.cashierMaxDiscountPercent ?? 10);
    const gross = Number(item.qty) * Number(item.unitPrice);
    const effectivePct =
      nextType === 'percent' ? Number(nextVal) : gross > 0 ? (Number(nextVal) / gross) * 100 : 0;

    if (!isAdmin && effectivePct > maxPct) {
      setPinAction({
        title: 'Admin PIN Required for Item Discount',
        message: `Cashier discount limit is ${maxPct}%. Enter Admin PIN to override.`,
        run: () => {
          setCart((prev) =>
            prev.map((it, i) =>
              i === idx ? { ...it, discountType: nextType, discountValue: nextVal } : it
            )
          );
        },
      });
      return;
    }
    setCart((prev) =>
      prev.map((it, i) =>
        i === idx ? { ...it, discountType: nextType, discountValue: nextVal } : it
      )
    );
  };

  const handleCheckoutSubmit = async (e) => {
    e.preventDefault();
    setProcessingSale(true);
    try {
      const normalizedPayments = payments.map((p) => ({
        mode: p.mode,
        amount: Number(p.amount || 0),
      }));
      const sale = await completeSale({
        cartItems: cart,
        customer: selectedCustomer,
        walkInName,
        walkInPhone,
        priceTier,
        cartDiscountType,
        cartDiscountValue,
        payments: normalizedPayments,
        notes: billNotes,
        user: activeUser,
        settings,
      });

      addToast(`Bill ${sale.invoiceNumber} completed!`, 'success');
      setCart([]);
      setSelectedCustomerId('');
      setWalkInName('');
      setWalkInPhone('');
      setCartDiscountValue(0);
      setBillNotes('');
      setCheckoutOpen(false);
      setPrintSale(sale);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setProcessingSale(false);
    }
  };

  const totalEnteredPayment = round2(payments.reduce((s, p) => s + Number(p.amount || 0), 0));
  const paymentDiff = round2(totalEnteredPayment - totals.grandTotal);
  const sym = settings.currencySymbol || '₹';

  return (
    <div className="flex h-full flex-col gap-2.5 lg:gap-3 lg:flex-row">
      {/* Mobile / Portrait Tablet Panel Switcher (< 1024px) */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#ECECEF] p-1 text-xs font-bold lg:hidden shrink-0">
        <button
          type="button"
          onClick={() => setMobilePanel('catalog')}
          className={`rounded-xl py-2 transition ${
            mobilePanel === 'catalog'
              ? 'bg-white text-[#222026] shadow-2xs'
              : 'text-[#6F6D78]'
          }`}
        >
          Catalog ({catalogItems.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('cart')}
          className={`rounded-xl py-2 transition ${
            mobilePanel === 'cart'
              ? 'bg-[#222026] text-white shadow-2xs'
              : 'text-[#6F6D78]'
          }`}
        >
          Cart ({cart.length}) • {formatCurrency(totals.grandTotal, sym)}
        </button>
      </div>

      {/* LEFT PANEL: Product Search, Categories & Catalog Grid */}
      <div
        className={`${
          mobilePanel === 'catalog' ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col gap-2.5 sm:gap-3 overflow-hidden min-h-0`}
      >
        {/* Top Action & Search Bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-3 shadow-xs">
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setHighlightIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.min(catalogItems.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const exactBarcode = variants.find(
                    (v) =>
                      v.barcode?.toLowerCase() === search.trim().toLowerCase() ||
                      (v.extraBarcodes || []).some(
                        (b) => b.toLowerCase() === search.trim().toLowerCase()
                      )
                  );
                  if (exactBarcode) {
                    const prod = productMap.get(exactBarcode.productId);
                    if (prod) {
                      addVariantToCart(prod, exactBarcode);
                      setSearch('');
                      return;
                    }
                  }
                  const picked = catalogItems[highlightIdx];
                  if (picked) {
                    addVariantToCart(picked.product, picked.variant);
                    setSearch('');
                  }
                }
              }}
              placeholder="Scan barcode or search items... [F2]"
              className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <button
            onClick={() => setScannerOpen(true)}
            title="Camera Barcode Scanner"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Camera className="h-4 w-4 text-indigo-600" /> Scan
          </button>

          <button
            onClick={() => setCustomItemOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
          >
            <Zap className="h-4 w-4" /> Quick Custom Item
          </button>

          <button
            onClick={() => setReturnsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-4 w-4 text-slate-600" /> Bills / Returns
          </button>

          {heldCarts.length > 0 && (
            <button
              onClick={() => setHeldModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
            >
              <PlayCircle className="h-4 w-4" /> Held ({heldCarts.length})
            </button>
          )}
        </div>

        {/* Category Tag Pills & Stock Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            onClick={() => setInStockOnly((v) => !v)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
              inStockOnly
                ? 'bg-emerald-600 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            In Stock Only
          </button>
          <button
            onClick={() => setSelectedTag('ALL')}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
              selectedTag === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            All Items
          </button>
          {allCategoryTags.map((tag) => (
            <button
              key={tag}
              onClick={() => setSelectedTag(tag)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                selectedTag === tag
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-y-auto pr-1">
          {catalogItems.length === 0 ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center">
              <ShoppingCart className="mb-2 h-10 w-10 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">
                {variants.length === 0 ? 'Your store catalog is empty' : 'No matching items found'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {variants.length === 0
                  ? 'Add products in Catalog & Stock, or use Quick Custom Item to bill immediately.'
                  : 'Try clearing your search or selecting All Items.'}
              </p>
              {variants.length === 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('inventory')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" /> Add Products in Catalog
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {catalogItems.map(({ product, variant }, idx) => {
              const tierPrice = getPriceForTier(variant, priceTier);
              const isHighlighted = idx === highlightIdx && search.trim().length > 0;
              const isOut = Number(variant.stock) <= 0;
              return (
                <button
                  key={variant.id}
                  onClick={() => addVariantToCart(product, variant)}
                  className={`group flex flex-col justify-between rounded-2xl border p-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md ${
                    isHighlighted
                      ? 'border-indigo-500 ring-2 ring-indigo-200 bg-indigo-50/40'
                      : 'border-slate-200 bg-white hover:border-indigo-300'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <span className="line-clamp-2 text-xs font-bold text-slate-900 group-hover:text-indigo-700">
                        {product.name}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                      {variant.variantName}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {(product.categories || []).slice(0, 2).map((c) => (
                        <span
                          key={c}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                        >
                          {c}
                        </span>
                      ))}
                      {product.trackSerial && (
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                          Serial
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-end justify-between border-t border-slate-100 pt-2">
                    <div>
                      <div className="text-sm font-extrabold text-indigo-700">
                        {formatCurrency(tierPrice, sym)}
                      </div>
                      <div className="text-[10px] text-slate-400">per {product.baseUnit}</div>
                    </div>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        isOut
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {variant.stock} {product.baseUnit}
                    </span>
                  </div>
                </button>
              );
            })}
            </div>
          )}
        </div>

        {/* Sticky Floating Bottom Cart Bar on Mobile/Tablet (< lg) */}
        {cart.length > 0 && (
          <div className="lg:hidden shrink-0 flex items-center justify-between gap-2 rounded-2xl bg-[#222026] px-3.5 py-2.5 text-white shadow-lg">
            <button
              type="button"
              onClick={() => setMobilePanel('cart')}
              className="flex flex-1 items-center gap-2 text-left min-w-0"
            >
              <span className="flex h-7 min-w-[28px] items-center justify-center rounded-xl bg-[#877FC1] px-1.5 text-xs font-extrabold">
                {cart.length}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">
                  Total: {formatCurrency(totals.grandTotal, sym)}
                </div>
                <div className="text-[10px] text-[#DBD3F5]">Tap to view / edit cart</div>
              </div>
            </button>
            <button
              type="button"
              onClick={openCheckout}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-[#222026]"
            >
              <CreditCard className="h-3.5 w-3.5" /> Pay
            </button>
          </div>
        )}
      </div>

      {/* RIGHT PANEL: Active Billing Cart */}
      <div
        className={`${
          mobilePanel === 'cart' ? 'flex flex-1 min-h-0' : 'hidden lg:flex'
        } w-full flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden lg:w-[410px] xl:w-[470px]`}
      >
        {/* Customer & Tier Selector */}
        <div className="border-b border-slate-200 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-500">
              Invoice No: <b className="font-mono text-slate-900">{nextInvoicePreview}</b>
            </span>
            <span className="text-slate-400">
              {selectedCustomer ? selectedCustomer.name : walkInName.trim() || 'Walk-in Customer'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-1 min-w-[160px]">
              <UserCheck className="h-4 w-4 text-slate-400 shrink-0" />
              <select
                value={selectedCustomerId}
                onChange={(e) => handleCustomerSelect(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-800"
              >
                <option value="">Walk-in Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
              {['retail', 'wholesale', 'vip'].map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => handleTierChange(tier)}
                  className={`rounded-md px-2 py-1 uppercase transition ${
                    priceTier === tier
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {tier === 'wholesale' ? 'WHS' : tier}
                </button>
              ))}
            </div>
          </div>

          {!selectedCustomer && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                placeholder="Customer Name (optional)"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="text"
                value={walkInPhone}
                onChange={(e) => setWalkInPhone(e.target.value)}
                placeholder="Phone (optional)"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {selectedCustomer && (
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]">
              <span className="text-slate-600">
                Khata Due:{' '}
                <b className={selectedCustomer.creditBalance > 0 ? 'text-rose-600' : 'text-slate-800'}>
                  {formatCurrency(selectedCustomer.creditBalance, sym)}
                </b>
              </span>
              <span className="text-slate-600">
                Store Credit:{' '}
                <b className="text-emerald-700">
                  {formatCurrency(selectedCustomer.storeCredit, sym)}
                </b>
              </span>
            </div>
          )}
        </div>

        {/* Cart Line Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2">
          {totals.items.length === 0 ? (
            <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center text-slate-400 p-6">
              <ShoppingCart className="mb-2 h-10 w-10 opacity-30" />
              <p className="text-sm font-medium">Cart is empty</p>
              <p className="text-xs mt-1">
                Scan a barcode, click an item, or press <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">F2</kbd> to search.
              </p>
            </div>
          ) : (
            totals.items.map((item, idx) => (
              <div key={item.lineId || idx} className="animate-item-in p-2.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900 truncate">{item.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {item.variantName} • GST {item.taxRate}% ({item.taxMode === 'inclusive' ? 'Incl' : 'Excl'})
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-extrabold text-slate-900">
                      {formatCurrency(item.lineTotal, sym)}
                    </div>
                    <button
                      onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                      className="mt-0.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  {/* Qty & Unit */}
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      value={item.qty}
                      onChange={(e) => {
                        const val = Math.max(0.001, Number(e.target.value));
                        setCart((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, qty: val } : it))
                        );
                      }}
                      className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center font-semibold"
                    />
                    {item.uomConversions?.length > 1 ? (
                      <select
                        value={item.unit}
                        onChange={(e) => {
                          const conv = item.uomConversions.find((u) => u.unit === e.target.value);
                          if (!conv) return;
                          const base = getPriceForTier(
                            {
                              retailPrice: item.basePrices?.retail ?? item.unitPrice,
                              wholesalePrice: item.basePrices?.wholesale ?? item.unitPrice,
                              vipPrice: item.basePrices?.vip ?? item.unitPrice,
                            },
                            priceTier
                          );
                          setCart((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? {
                                    ...it,
                                    unit: conv.unit,
                                    uomFactor: conv.factor,
                                    unitPrice: round2(base * conv.factor),
                                  }
                                : it
                            )
                          );
                        }}
                        className="rounded-lg border border-slate-300 bg-slate-50 px-1.5 py-1 text-[11px] font-medium"
                      >
                        {item.uomConversions.map((u) => (
                          <option key={u.unit} value={u.unit}>
                            {u.unit}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] text-slate-500">{item.unit}</span>
                    )}
                    <span className="text-[11px] text-slate-400">
                      @ {formatCurrency(item.unitPrice, sym)}
                    </span>
                  </div>

                  {/* Item Discount */}
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">Disc:</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.discountValue || ''}
                      placeholder="0"
                      onChange={(e) =>
                        applyItemDiscountWithRbac(idx, item.discountType, Number(e.target.value || 0))
                      }
                      className="w-14 rounded-lg border border-slate-200 px-1.5 py-1 text-right text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        applyItemDiscountWithRbac(
                          idx,
                          item.discountType === 'percent' ? 'flat' : 'percent',
                          item.discountValue
                        )
                      }
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[10px] font-bold text-slate-600"
                    >
                      {item.discountType === 'percent' ? '%' : sym}
                    </button>
                  </div>
                </div>

                {item.trackSerial && !item.isCustomItem && (
                  <div className="flex items-center justify-between rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11px]">
                    <span className="text-sky-800 font-medium">
                      Serials: {item.serialNumbers?.length || 0} /{' '}
                      {Math.round(Number(item.qty) * Number(item.uomFactor || 1))}
                      {item.serialNumbers?.length > 0 && ` (${item.serialNumbers.join(', ')})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => openSerialPicker(idx)}
                      className="inline-flex items-center gap-1 font-bold text-sky-700 hover:underline"
                    >
                      <Cpu className="h-3 w-3" /> Select IMEI/SN
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Cart Summary & Footer Actions */}
        <div className="border-t border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>Cart Discount</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                step="0.01"
                value={cartDiscountValue || ''}
                placeholder="0"
                onChange={(e) =>
                  applyCartDiscountWithRbac(cartDiscountType, Number(e.target.value || 0))
                }
                className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  applyCartDiscountWithRbac(
                    cartDiscountType === 'percent' ? 'flat' : 'percent',
                    cartDiscountValue
                  )
                }
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-700"
              >
                {cartDiscountType === 'percent' ? '%' : sym}
              </button>
            </div>
          </div>

          <div className="space-y-1 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Subtotal ({cart.length} lines)</span>
              <span>{formatCurrency(totals.subtotal, sym)}</span>
            </div>
            <div className="flex justify-between">
              <span>GST / Tax Total</span>
              <span>{formatCurrency(totals.taxTotal, sym)}</span>
            </div>
            {totals.cartDiscountAmount > 0 && (
              <div className="flex justify-between text-rose-600">
                <span>Cart Discount</span>
                <span>-{formatCurrency(totals.cartDiscountAmount, sym)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-lg font-extrabold text-slate-900">
              <span>Grand Total</span>
              <span>{formatCurrency(totals.grandTotal, sym)}</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleHoldCart}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <PauseCircle className="h-4 w-4" /> Hold [F4]
            </button>
            <button
              type="button"
              onClick={() => setCart([])}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
            >
              <X className="h-4 w-4" /> Clear
            </button>
            <button
              type="button"
              onClick={openCheckout}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <CreditCard className="h-4 w-4" /> Pay [F8]
            </button>
          </div>
        </div>
      </div>

      {/* Camera Barcode Scanner */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleBarcodeMatch}
      />

      {/* Quick Custom Item Modal */}
      {customItemOpen && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customItemForm.name.trim()) return;
              setCart((prev) => [
                ...prev,
                {
                  lineId: generateId('line'),
                  productId: 'custom',
                  variantId: 'custom',
                  name: customItemForm.name.trim(),
                  variantName: 'Quick Custom Item',
                  sku: 'CUSTOM',
                  barcode: '',
                  hsnCode: '',
                  qty: Number(customItemForm.qty || 1),
                  unit: customItemForm.unit || 'Pcs',
                  uomFactor: 1,
                  unitPrice: Number(customItemForm.price || 0),
                  costPrice: 0,
                  taxRate: Number(customItemForm.taxRate || 0),
                  taxMode: customItemForm.taxMode,
                  discountType: 'flat',
                  discountValue: 0,
                  isCustomItem: true,
                },
              ]);
              setCustomItemForm({
                name: '',
                price: '',
                qty: 1,
                unit: 'Pcs',
                taxRate: 0,
                taxMode: 'inclusive',
              });
              setCustomItemOpen(false);
            }}
            className="animate-modal-pop max-h-[92dvh] overflow-y-auto w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Quick Custom Item</h3>
              <button type="button" onClick={() => setCustomItemOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Item Name *</label>
              <input
                type="text"
                required
                autoFocus
                value={customItemForm.name}
                onChange={(e) => setCustomItemForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g., Loose Vegetables, Alteration Charge"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">Rate ({sym}) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={customItemForm.price}
                  onChange={(e) => setCustomItemForm((f) => ({ ...f, price: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Qty</label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={customItemForm.qty}
                  onChange={(e) => setCustomItemForm((f) => ({ ...f, qty: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Unit</label>
                <input
                  type="text"
                  value={customItemForm.unit}
                  onChange={(e) => setCustomItemForm((f) => ({ ...f, unit: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">GST %</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={customItemForm.taxRate}
                  onChange={(e) => setCustomItemForm((f) => ({ ...f, taxRate: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Tax Mode</label>
                <select
                  value={customItemForm.taxMode}
                  onChange={(e) => setCustomItemForm((f) => ({ ...f, taxMode: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="inclusive">Inclusive</option>
                  <option value="exclusive">Exclusive</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCustomItemOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Add to Cart
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Serial / IMEI Picker Modal */}
      {serialPickerIdx !== null && cart[serialPickerIdx] && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">
                Select Serial / IMEI ({cart[serialPickerIdx].serialNumbers?.length || 0} /{' '}
                {Math.round(
                  Number(cart[serialPickerIdx].qty) * Number(cart[serialPickerIdx].uomFactor || 1)
                )}
                )
              </h3>
              <button onClick={() => setSerialPickerIdx(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5 rounded-xl border border-slate-200 p-2">
              {availableSerials.length === 0 ? (
                <p className="p-3 text-xs text-rose-600">No in-stock serial numbers available.</p>
              ) : (
                availableSerials.map((s) => {
                  const selected = cart[serialPickerIdx].serialNumbers?.includes(s.serialNumber);
                  return (
                    <label
                      key={s.id}
                      className={`flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-xs font-mono ${
                        selected ? 'bg-indigo-50 text-indigo-900 font-bold' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span>{s.serialNumber}</span>
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={(e) => {
                          setCart((prev) =>
                            prev.map((it, i) => {
                              if (i !== serialPickerIdx) return it;
                              const nextSerials = e.target.checked
                                ? [...(it.serialNumbers || []), s.serialNumber]
                                : (it.serialNumbers || []).filter((x) => x !== s.serialNumber);
                              return { ...it, serialNumbers: nextSerials };
                            })
                          );
                        }}
                      />
                    </label>
                  );
                })
              )}
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setSerialPickerIdx(null)}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Held Carts Modal */}
      {heldModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Parked / Held Bills ({heldCarts.length})</h3>
              <div className="flex items-center gap-2">
                {heldCarts.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (window.confirm(`Clear all ${heldCarts.length} held bills?`)) {
                        await db.heldCarts.clear();
                        addToast('Cleared all held bills.', 'info');
                      }
                    }}
                    className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                  >
                    Clear All
                  </button>
                )}
                <button onClick={() => setHeldModalOpen(false)}>
                  <X className="h-5 w-5 text-slate-400" />
                </button>
              </div>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {heldCarts.map((hc) => (
                <div
                  key={hc.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">{hc.label}</div>
                    <div className="text-slate-500">{hc.items?.length || 0} item(s)</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleResumeHeldCart(hc)}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                    >
                      Resume
                    </button>
                    <button
                      onClick={() => db.heldCarts.delete(hc.id)}
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Split Payment Checkout Modal */}
      {checkoutOpen && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCheckoutSubmit}
            className="animate-modal-pop max-h-[92dvh] overflow-y-auto w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Checkout & Split Payment</h3>
                <p className="text-xs text-slate-500">
                  {selectedCustomer ? `Customer: ${selectedCustomer.name}` : 'Walk-in Customer'}
                </p>
              </div>
              <button type="button" onClick={() => setCheckoutOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="rounded-xl bg-indigo-50 p-4 flex items-center justify-between">
              <span className="text-sm font-semibold text-indigo-900">Payable Grand Total</span>
              <span className="text-2xl font-extrabold text-indigo-700">
                {formatCurrency(totals.grandTotal, sym)}
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Payment Modes</span>
                <button
                  type="button"
                  onClick={() => {
                    const remaining = Math.max(0, round2(totals.grandTotal - totalEnteredPayment));
                    setPayments((prev) => [
                      ...prev,
                      { mode: 'UPI', amount: remaining > 0 ? String(remaining) : '' },
                    ]);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                >
                  <PlusCircle className="h-3.5 w-3.5" /> Add Split Mode
                </button>
              </div>

              {payments.map((p, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={p.mode}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, mode: e.target.value } : row))
                      )
                    }
                    className="w-28 sm:w-40 rounded-xl border border-slate-300 px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI / QR</option>
                    <option value="Card">Card</option>
                    <option value="Khata" disabled={!selectedCustomer}>
                      Khata (Credit)
                    </option>
                    <option
                      value="StoreCredit"
                      disabled={!selectedCustomer || Number(selectedCustomer?.storeCredit || 0) <= 0}
                    >
                      Store Credit ({formatCurrency(selectedCustomer?.storeCredit || 0, sym)})
                    </option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={p.amount}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, amount: e.target.value } : row))
                      )
                    }
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-right"
                    autoFocus={idx === 0}
                  />
                  {payments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPayments((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg p-2 text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span>Total Tendered:</span>
                <b>{formatCurrency(totalEnteredPayment, sym)}</b>
              </div>
              {paymentDiff < -0.01 ? (
                <div className="flex justify-between text-rose-600 font-bold">
                  <span>Short by:</span>
                  <span>{formatCurrency(Math.abs(paymentDiff), sym)}</span>
                </div>
              ) : (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Change to Return:</span>
                  <span>{formatCurrency(Math.max(0, paymentDiff), sym)}</span>
                </div>
              )}
            </div>

            <div>
              <input
                type="text"
                value={billNotes}
                onChange={(e) => setBillNotes(e.target.value)}
                placeholder="Optional invoice notes..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={processingSale || paymentDiff < -0.01}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {processingSale ? 'Completing...' : 'Complete & Print Invoice'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ReturnsModal
        isOpen={returnsOpen}
        onClose={() => setReturnsOpen(false)}
        onViewInvoice={(sale) => setPrintSale(sale)}
      />

      <InvoicePrintModal
        isOpen={Boolean(printSale)}
        onClose={() => setPrintSale(null)}
        sale={printSale}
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
