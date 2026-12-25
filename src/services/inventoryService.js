import { db, generateId, getOrCreateTerminalCode } from '../db/db';
import { round2 } from '../utils/posCalculations';

/**
 * Allocates stock using First-Expired, First-Out (FEFO) across batches.
 * Returns { allocations: [{ batchId, batchNumber, expiryDate, qty }], unbatchedQty }
 */
export async function allocateFefoBatches(variantId, baseQtyNeeded) {
  let remaining = round2(baseQtyNeeded);
  const batches = await db.batches.where('variantId').equals(variantId).toArray();

  // Sort FEFO: dated batches earliest expiry first, undated batches last
  const activeBatches = batches
    .filter((b) => Number(b.quantity) > 0)
    .sort((a, b) => {
      if (a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate);
      if (a.expiryDate) return -1;
      if (b.expiryDate) return 1;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });

  const allocations = [];
  for (const batch of activeBatches) {
    if (remaining <= 0) break;
    const take = Math.min(Number(batch.quantity), remaining);
    if (take > 0) {
      await db.batches.update(batch.id, { quantity: round2(Number(batch.quantity) - take) });
      allocations.push({
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        expiryDate: batch.expiryDate || '',
        qty: round2(take),
      });
      remaining = round2(remaining - take);
    }
  }

  return { allocations, unbatchedQty: remaining };
}

export async function recordStockAdjustment({
  productId,
  variantId,
  productName,
  variantName,
  adjustmentType, // 'add' | 'subtract'
  quantity,
  reasonCode,
  notes = '',
  batchId = '',
  serialNumbers = [],
  user,
}) {
  const qty = Math.abs(Number(quantity || 0));
  if (qty <= 0) throw new Error('Adjustment quantity must be greater than zero.');
  if (!reasonCode) throw new Error('A reason code is mandatory for stock adjustments.');

  const now = new Date().toISOString();

  return db.transaction(
    'rw',
    [db.variants, db.batches, db.serials, db.stockAdjustments],
    async () => {
      const variant = await db.variants.get(variantId);
      if (!variant) throw new Error('Variant not found.');

      const previousStock = Number(variant.stock || 0);
      const newStock =
        adjustmentType === 'add'
          ? round2(previousStock + qty)
          : round2(Math.max(0, previousStock - qty));

      await db.variants.update(variantId, { stock: newStock, updatedAt: now });

      if (batchId) {
        const batch = await db.batches.get(batchId);
        if (batch) {
          const nextBatchQty =
            adjustmentType === 'add'
              ? round2(Number(batch.quantity) + qty)
              : round2(Math.max(0, Number(batch.quantity) - qty));
          await db.batches.update(batchId, { quantity: nextBatchQty });
        }
      }

      if (serialNumbers.length > 0) {
        if (adjustmentType === 'add') {
          const toAdd = serialNumbers.map((sn) => ({
            id: generateId('ser'),
            productId,
            variantId,
            serialNumber: sn.trim(),
            status: 'in_stock',
            costPrice: Number(variant.costPrice || 0),
            createdAt: now,
            updatedAt: now,
          }));
          await db.serials.bulkPut(toAdd);
        } else {
          const targetStatus = reasonCode === 'Damaged' || reasonCode === 'Expired' ? 'damaged' : 'sold';
          const existing = await db.serials.where('variantId').equals(variantId).toArray();
          for (const sn of serialNumbers) {
            const match = existing.find((s) => s.serialNumber === sn && s.status === 'in_stock');
            if (match) {
              await db.serials.update(match.id, { status: targetStatus, updatedAt: now });
            }
          }
        }
      }

      const adj = {
        id: generateId('adj'),
        productId,
        variantId,
        productName,
        variantName,
        adjustmentType,
        quantity: qty,
        reasonCode,
        notes,
        batchId,
        serialNumbers,
        previousStock,
        newStock,
        userId: user?.id || 'system',
        userName: user?.name || 'System',
        createdAt: now,
      };
      await db.stockAdjustments.put(adj);
      return adj;
    }
  );
}

export async function receivePurchaseOrder({
  supplierId,
  supplierName,
  invoiceRef = '',
  items,
  paidAmount = 0,
  paymentMode = 'Cash',
  poPrefix = 'PO',
  user,
}) {
  if (!items || items.length === 0) {
    throw new Error('Add at least one item to receive purchase stock.');
  }

  const now = new Date().toISOString();
  const term = getOrCreateTerminalCode();
  const datePart = now.slice(0, 10).replace(/-/g, '');
  let poSeq = (await db.purchases.count()) + 1;
  let poNumber = `${poPrefix}-${datePart}-${term}-${String(poSeq).padStart(4, '0')}`;
  while (await db.purchases.where('poNumber').equals(poNumber).count()) {
    poSeq += 1;
    poNumber = `${poPrefix}-${datePart}-${term}-${String(poSeq).padStart(4, '0')}`;
  }

  const totalAmount = round2(items.reduce((s, it) => s + Number(it.lineTotal || 0), 0));
  const paid = round2(Math.min(totalAmount, Math.max(0, Number(paidAmount || 0))));
  const balanceDue = round2(Math.max(0, totalAmount - paid));

  return db.transaction(
    'rw',
    [db.purchases, db.variants, db.batches, db.serials, db.suppliers, db.khataLedger],
    async () => {
      const poId = generateId('po');

      for (const item of items) {
        const variant = await db.variants.get(item.variantId);
        if (!variant) continue;

        const baseQtyAdded = round2(Number(item.qty) * Number(item.uomFactor || 1));
        const unitCostInBase =
          baseQtyAdded > 0 ? round2(Number(item.lineTotal) / baseQtyAdded) : Number(variant.costPrice || 0);

        await db.variants.update(variant.id, {
          stock: round2(Number(variant.stock || 0) + baseQtyAdded),
          costPrice: unitCostInBase > 0 ? unitCostInBase : variant.costPrice,
          updatedAt: now,
        });

        if (item.batchNumber || item.expiryDate) {
          await db.batches.put({
            id: generateId('bat'),
            productId: item.productId,
            variantId: item.variantId,
            batchNumber: item.batchNumber || `BAT-${datePart}`,
            mfgDate: item.mfgDate || '',
            expiryDate: item.expiryDate || '',
            costPrice: unitCostInBase,
            quantity: baseQtyAdded,
            initialQuantity: baseQtyAdded,
            purchaseId: poId,
            createdAt: now,
          });
        }

        if (Array.isArray(item.serialNumbers) && item.serialNumbers.length > 0) {
          const serialDocs = item.serialNumbers
            .map((s) => s.trim())
            .filter(Boolean)
            .map((sn) => ({
              id: generateId('ser'),
              productId: item.productId,
              variantId: item.variantId,
              serialNumber: sn,
              status: 'in_stock',
              purchaseId: poId,
              costPrice: unitCostInBase,
              createdAt: now,
              updatedAt: now,
            }));
          if (serialDocs.length > 0) {
            await db.serials.bulkPut(serialDocs);
          }
        }
      }

      const poDoc = {
        id: poId,
        poNumber,
        supplierId: supplierId || '',
        supplierName: supplierName || 'Direct / Cash Supplier',
        invoiceRef,
        status: 'received',
        items,
        totalAmount,
        paidAmount: paid,
        balanceDue,
        paymentMode,
        createdAt: now,
        createdBy: user?.name || 'Admin',
      };
      await db.purchases.put(poDoc);

      if (supplierId && balanceDue > 0) {
        const sup = await db.suppliers.get(supplierId);
        if (sup) {
          const nextBal = round2(Number(sup.payableBalance || 0) + balanceDue);
          await db.suppliers.update(supplierId, {
            payableBalance: nextBal,
            updatedAt: now,
          });
          await db.khataLedger.put({
            id: generateId('kht'),
            partyType: 'supplier',
            partyId: supplierId,
            partyName: sup.name,
            type: 'purchase_credit',
            amount: balanceDue,
            balanceAfter: nextBal,
            paymentMode: 'Credit',
            referenceId: poId,
            referenceNumber: poNumber,
            notes: invoiceRef ? `Supplier Inv: ${invoiceRef}` : 'Purchase Inward Credit',
            createdAt: now,
            createdBy: user?.name || 'Admin',
          });
        }
      }

      return poDoc;
    }
  );
}
