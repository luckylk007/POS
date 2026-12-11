export function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function getPriceForTier(variant, tier = 'retail') {
  if (!variant) return 0;
  if (tier === 'wholesale' && Number(variant.wholesalePrice) > 0) {
    return Number(variant.wholesalePrice);
  }
  if (tier === 'vip' && Number(variant.vipPrice) > 0) {
    return Number(variant.vipPrice);
  }
  return Number(variant.retailPrice || 0);
}

/**
 * Calculates line item taxable amount, tax amount, discount, and line total
 * supporting both Tax-Inclusive and Tax-Exclusive pricing modes.
 */
export function calculateCartItem(item) {
  const qty = Number(item.qty || 0);
  const unitPrice = Number(item.unitPrice || 0);
  const taxRate = Number(item.taxRate || 0);
  const taxMode = item.taxMode || 'inclusive';
  const gross = round2(qty * unitPrice);

  let discountAmount = 0;
  if (item.discountType === 'percent') {
    discountAmount = round2((gross * Math.min(100, Math.max(0, Number(item.discountValue || 0)))) / 100);
  } else {
    discountAmount = round2(Math.min(gross, Math.max(0, Number(item.discountValue || 0))));
  }

  const afterDiscount = round2(Math.max(0, gross - discountAmount));

  let taxableAmount = afterDiscount;
  let taxAmount = 0;
  let lineTotal = afterDiscount;

  if (taxRate > 0) {
    if (taxMode === 'inclusive') {
      taxableAmount = round2(afterDiscount / (1 + taxRate / 100));
      taxAmount = round2(afterDiscount - taxableAmount);
      lineTotal = afterDiscount;
    } else {
      taxableAmount = afterDiscount;
      taxAmount = round2((taxableAmount * taxRate) / 100);
      lineTotal = round2(taxableAmount + taxAmount);
    }
  }

  return {
    ...item,
    gross,
    discountAmount,
    taxableAmount,
    taxAmount,
    lineTotal,
  };
}

/**
 * Calculates full cart totals including item taxes, cart-level discount,
 * and tax slab breakdown.
 */
export function calculateCartTotals(items, cartDiscountType = 'flat', cartDiscountValue = 0) {
  const computedItems = items.map(calculateCartItem);

  const subtotalBeforeCartDiscount = round2(computedItems.reduce((s, it) => s + it.lineTotal, 0));
  const itemDiscountTotal = round2(computedItems.reduce((s, it) => s + it.discountAmount, 0));

  let cartDiscountAmount = 0;
  if (cartDiscountType === 'percent') {
    cartDiscountAmount = round2(
      (subtotalBeforeCartDiscount * Math.min(100, Math.max(0, Number(cartDiscountValue || 0)))) / 100
    );
  } else {
    cartDiscountAmount = round2(
      Math.min(subtotalBeforeCartDiscount, Math.max(0, Number(cartDiscountValue || 0)))
    );
  }

  // Proportionally scale tax & taxable if a cart-level discount is applied
  const ratio =
    subtotalBeforeCartDiscount > 0
      ? Math.max(0, (subtotalBeforeCartDiscount - cartDiscountAmount) / subtotalBeforeCartDiscount)
      : 1;

  const taxBreakdown = {};
  let taxTotal = 0;

  for (const it of computedItems) {
    const rateKey = String(Number(it.taxRate || 0));
    if (!taxBreakdown[rateKey]) {
      taxBreakdown[rateKey] = { taxable: 0, tax: 0 };
    }
    const adjTaxable = round2(it.taxableAmount * ratio);
    const adjTax = round2(it.taxAmount * ratio);
    taxBreakdown[rateKey].taxable = round2(taxBreakdown[rateKey].taxable + adjTaxable);
    taxBreakdown[rateKey].tax = round2(taxBreakdown[rateKey].tax + adjTax);
    taxTotal = round2(taxTotal + adjTax);
  }

  const grandTotal = round2(Math.max(0, subtotalBeforeCartDiscount - cartDiscountAmount));

  return {
    items: computedItems,
    subtotal: subtotalBeforeCartDiscount,
    itemDiscountTotal,
    cartDiscountAmount,
    taxTotal,
    taxBreakdown,
    grandTotal,
  };
}
