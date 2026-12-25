import { db, generateId, getOrCreateTerminalCode } from '../db/db';
import { calculateCartTotals, round2 } from '../utils/posCalculations';
import { allocateFefoBatches } from './inventoryService';

export async function completeSale({
  cartItems,
  customer,
  walkInName = '',
  walkInPhone = '',
  priceTier = 'retail',
  cartDiscountType = 'flat',
  cartDiscountValue = 0,
  payments = [],
  notes = '',
  user,
  settings,
}) {
  if (!cartItems || cartItems.length === 0) {
    throw new Error('Cart is empty.');
  }

  for (const item of cartItems) {
    if (item.trackSerial && !item.isCustomItem) {
      const needed = Math.round(Number(item.qty) * Number(item.uomFactor || 1));
      if (!item.serialNumbers || item.serialNumbers.length !== needed) {
        throw new Error(
          `Please select ${needed} Serial/IMEI number(s) for "${item.name}".`
        );
      }
    }
  }

  const calc = calculateCartTotals(cartItems, cartDiscountType, cartDiscountValue);
  const totalTendered = round2(payments.reduce((s, p) => s + Number(p.amount || 0), 0));
  const creditPayment = round2(
    payments.filter((p) => p.mode === 'Khata').reduce((s, p) => s + Number(p.amount || 0), 0)
  );
  const storeCreditUsed = round2(
    payments.filter((p) => p.mode === 'StoreCredit').reduce((s, p) => s + Number(p.amount || 0), 0)
  );

  if (creditPayment > 0 && !customer) {
    throw new Error('Please select a Customer to bill on Khata (Credit).');
  }
  if (storeCreditUsed > 0 && (!customer || Number(customer.storeCredit || 0) < storeCreditUsed)) {
    throw new Error('Customer does not have enough Store Credit.');
  }
  if (totalTendered + 0.01 < calc.grandTotal) {
    throw new Error('Total payment is less than the Grand Total.');
  }

  const now = new Date().toISOString();
  const datePart = now.slice(0, 10).replace(/-/g, '');
  const prefix = settings?.invoicePrefix || 'INV';

  return db.transaction(
    'rw',
    [db.sales, db.variants, db.batches, db.serials, db.customers, db.khataLedger],
    async () => {
      const term = getOrCreateTerminalCode();
      let seq = (await db.sales.count()) + 1;
      let invoiceNumber = `${prefix}-${datePart}-${term}-${String(seq).padStart(4, '0')}`;
      while (await db.sales.where('invoiceNumber').equals(invoiceNumber).count()) {
        seq += 1;
        invoiceNumber = `${prefix}-${datePart}-${term}-${String(seq).padStart(4, '0')}`;
      }
      const saleId = generateId('sale');

      const finalItems = [];
      for (const item of calc.items) {
        let batchAllocations = [];
        if (!item.isCustomItem && item.variantId) {
          const variant = await db.variants.get(item.variantId);
          if (variant) {
            const baseDeduct = round2(Number(item.qty) * Number(item.uomFactor || 1));
            const nextStock = round2(Math.max(0, Number(variant.stock || 0) - baseDeduct));
            await db.variants.update(variant.id, { stock: nextStock, updatedAt: now });

            if (item.trackBatchExpiry) {
              const fefo = await allocateFefoBatches(variant.id, baseDeduct);
              batchAllocations = fefo.allocations;
            }

            if (item.trackSerial && item.serialNumbers?.length) {
              const allSerials = await db.serials.where('variantId').equals(variant.id).toArray();
              for (const sn of item.serialNumbers) {
                const rec = allSerials.find((s) => s.serialNumber === sn && s.status === 'in_stock');
                if (rec) {
                  await db.serials.update(rec.id, {
                    status: 'sold',
                    saleId,
                    updatedAt: now,
                  });
                }
              }
            }
          }
        }

        finalItems.push({
          ...item,
          batchAllocations,
          returnedQty: 0,
        });
      }

      const changeGiven = round2(Math.max(0, totalTendered - calc.grandTotal));
      const paidAmount = round2(Math.max(0, calc.grandTotal - creditPayment));

      const saleDoc = {
        id: saleId,
        invoiceNumber,
        createdAt: now,
        customerId: customer?.id || '',
        customerName: customer?.name || walkInName.trim() || 'Walk-in Customer',
        customerPhone: customer?.phone || walkInPhone.trim() || '',
        priceTier,
        cashierId: user?.id || 'system',
        cashierName: user?.name || 'Cashier',
        items: finalItems,
        subtotal: calc.subtotal,
        itemDiscountTotal: calc.itemDiscountTotal,
        cartDiscountType,
        cartDiscountValue: Number(cartDiscountValue || 0),
        cartDiscountAmount: calc.cartDiscountAmount,
        taxTotal: calc.taxTotal,
        taxBreakdown: calc.taxBreakdown,
        grandTotal: calc.grandTotal,
        payments: payments.filter((p) => Number(p.amount) > 0),
        paidAmount,
        creditAmount: creditPayment,
        changeGiven,
        status: 'completed',
        notes,
      };

      await db.sales.put(saleDoc);

      if (customer) {
        const custDoc = await db.customers.get(customer.id);
        if (custDoc) {
          const nextCredit = round2(Number(custDoc.creditBalance || 0) + creditPayment);
          const nextStoreCredit = round2(Math.max(0, Number(custDoc.storeCredit || 0) - storeCreditUsed));
          await db.customers.update(custDoc.id, {
            creditBalance: nextCredit,
            storeCredit: nextStoreCredit,
            updatedAt: now,
          });

          if (creditPayment > 0) {
            await db.khataLedger.put({
              id: generateId('kht'),
              partyType: 'customer',
              partyId: custDoc.id,
              partyName: custDoc.name,
              type: 'credit_sale',
              amount: creditPayment,
              balanceAfter: nextCredit,
              paymentMode: 'Khata',
              referenceId: saleId,
              referenceNumber: invoiceNumber,
              notes: `Credit portion on ${invoiceNumber}`,
              createdAt: now,
              createdBy: user?.name || 'Cashier',
            });
          }
        }
      }

      return saleDoc;
    }
  );
}

export async function processSaleReturn({
  sale,
  returnItems, // [{ itemIndex, qty, restock, serialNumbers }]
  refundMode = 'Cash', // 'Cash' | 'UPI' | 'StoreCredit' | 'KhataAdjust'
  reason = 'Customer Return',
  user,
  settings,
}) {
  const validLines = returnItems.filter((r) => Number(r.qty) > 0);
  if (validLines.length === 0) {
    throw new Error('Select at least one item quantity to return.');
  }

  const now = new Date().toISOString();
  const datePart = now.slice(0, 10).replace(/-/g, '');
  const prefix = settings?.returnPrefix || 'RET';

  return db.transaction(
    'rw',
    [db.sales, db.saleReturns, db.variants, db.batches, db.serials, db.customers, db.khataLedger],
    async () => {
      const liveSale = await db.sales.get(sale.id);
      if (!liveSale) throw new Error('Original invoice not found.');

      const term = getOrCreateTerminalCode();
      let retSeq = (await db.saleReturns.count()) + 1;
      let returnNumber = `${prefix}-${datePart}-${term}-${String(retSeq).padStart(4, '0')}`;
      while (await db.saleReturns.where('returnNumber').equals(returnNumber).count()) {
        retSeq += 1;
        returnNumber = `${prefix}-${datePart}-${term}-${String(retSeq).padStart(4, '0')}`;
      }
      const returnId = generateId('ret');

      let totalRefund = 0;
      const recordedItems = [];

      const updatedSaleItems = liveSale.items.map((it) => ({ ...it }));

      for (const req of validLines) {
        const saleItem = updatedSaleItems[req.itemIndex];
        if (!saleItem) continue;

        const maxReturnable = round2(Number(saleItem.qty) - Number(saleItem.returnedQty || 0));
        const returnQty = round2(Math.min(maxReturnable, Number(req.qty)));
        if (returnQty <= 0) continue;

        const perUnitNet =
          Number(saleItem.qty) > 0 ? Number(saleItem.lineTotal) / Number(saleItem.qty) : 0;
        const refundAmount = round2(perUnitNet * returnQty);
        totalRefund = round2(totalRefund + refundAmount);

        saleItem.returnedQty = round2(Number(saleItem.returnedQty || 0) + returnQty);

        if (!saleItem.isCustomItem && saleItem.variantId) {
          const baseRestore = round2(returnQty * Number(saleItem.uomFactor || 1));

          if (req.restock) {
            const variant = await db.variants.get(saleItem.variantId);
            if (variant) {
              await db.variants.update(variant.id, {
                stock: round2(Number(variant.stock || 0) + baseRestore),
                updatedAt: now,
              });
            }

            // Restore batch if batch allocations exist
            if (saleItem.batchAllocations?.length > 0) {
              const targetBatchId = saleItem.batchAllocations[0].batchId;
              const batch = await db.batches.get(targetBatchId);
              if (batch) {
                await db.batches.update(batch.id, {
                  quantity: round2(Number(batch.quantity || 0) + baseRestore),
                });
              }
            }
          }

          if (req.serialNumbers?.length > 0) {
            const varSerials = await db.serials
              .where('variantId')
              .equals(saleItem.variantId)
              .toArray();
            for (const sn of req.serialNumbers) {
              const match = varSerials.find((s) => s.serialNumber === sn);
              if (match) {
                await db.serials.update(match.id, {
                  status: req.restock ? 'in_stock' : 'returned',
                  saleId: req.restock ? '' : liveSale.id,
                  updatedAt: now,
                });
              }
            }
          }
        }

        recordedItems.push({
          variantId: saleItem.variantId,
          productId: saleItem.productId,
          name: saleItem.name,
          variantName: saleItem.variantName,
          qty: returnQty,
          unit: saleItem.unit,
          uomFactor: saleItem.uomFactor || 1,
          refundAmount,
          restock: Boolean(req.restock),
          serialNumbers: req.serialNumbers || [],
        });
      }

      if (recordedItems.length === 0) {
        throw new Error('No returnable quantities left on the selected items.');
      }

      const allReturned = updatedSaleItems.every(
        (it) => round2(Number(it.qty) - Number(it.returnedQty || 0)) <= 0
      );

      await db.sales.update(liveSale.id, {
        items: updatedSaleItems,
        status: allReturned ? 'returned' : 'partial_return',
      });

      if (liveSale.customerId) {
        const cust = await db.customers.get(liveSale.customerId);
        if (cust) {
          if (refundMode === 'StoreCredit') {
            await db.customers.update(cust.id, {
              storeCredit: round2(Number(cust.storeCredit || 0) + totalRefund),
              updatedAt: now,
            });
          } else if (refundMode === 'KhataAdjust') {
            const nextBal = round2(Number(cust.creditBalance || 0) - totalRefund);
            await db.customers.update(cust.id, {
              creditBalance: nextBal,
              updatedAt: now,
            });
            await db.khataLedger.put({
              id: generateId('kht'),
              partyType: 'customer',
              partyId: cust.id,
              partyName: cust.name,
              type: 'return_adjust',
              amount: totalRefund,
              balanceAfter: nextBal,
              paymentMode: 'Return Credit',
              referenceId: returnId,
              referenceNumber: returnNumber,
              notes: `Return against ${liveSale.invoiceNumber}: ${reason}`,
              createdAt: now,
              createdBy: user?.name || 'Cashier',
            });
          }
        }
      }

      const retDoc = {
        id: returnId,
        returnNumber,
        saleId: liveSale.id,
        invoiceNumber: liveSale.invoiceNumber,
        customerId: liveSale.customerId || '',
        customerName: liveSale.customerName || 'Walk-in Customer',
        items: recordedItems,
        totalRefund,
        refundMode,
        reason,
        processedBy: user?.name || 'Cashier',
        createdAt: now,
      };
      await db.saleReturns.put(retDoc);
      return retDoc;
    }
  );
}

export async function voidSale({ sale, reason = 'Cancelled / Wrong Bill', user }) {
  if (!sale) throw new Error('Invoice not found.');
  const now = new Date().toISOString();

  return db.transaction(
    'rw',
    [db.sales, db.variants, db.batches, db.serials, db.customers, db.khataLedger],
    async () => {
      const liveSale = await db.sales.get(sale.id);
      if (!liveSale) throw new Error('Invoice not found.');
      if (liveSale.status === 'voided') {
        throw new Error('This invoice has already been voided.');
      }

      for (const it of liveSale.items || []) {
        const remainingQty = round2(Math.max(0, Number(it.qty) - Number(it.returnedQty || 0)));
        if (remainingQty <= 0 || it.isCustomItem || !it.variantId) continue;

        const baseRestore = round2(remainingQty * Number(it.uomFactor || 1));
        const variant = await db.variants.get(it.variantId);
        if (variant) {
          await db.variants.update(variant.id, {
            stock: round2(Number(variant.stock || 0) + baseRestore),
            updatedAt: now,
          });
        }

        if (it.batchAllocations?.length > 0) {
          const targetBatchId = it.batchAllocations[0].batchId;
          const batch = await db.batches.get(targetBatchId);
          if (batch) {
            await db.batches.update(batch.id, {
              quantity: round2(Number(batch.quantity || 0) + baseRestore),
            });
          }
        }

        if (it.serialNumbers?.length > 0) {
          const varSerials = await db.serials.where('variantId').equals(it.variantId).toArray();
          for (const sn of it.serialNumbers) {
            const match = varSerials.find((s) => s.serialNumber === sn && s.saleId === liveSale.id);
            if (match) {
              await db.serials.update(match.id, {
                status: 'in_stock',
                saleId: '',
                updatedAt: now,
              });
            }
          }
        }
      }

      if (liveSale.customerId && Number(liveSale.creditAmount || 0) > 0) {
        const cust = await db.customers.get(liveSale.customerId);
        if (cust) {
          const reverseAmt = round2(Number(liveSale.creditAmount || 0));
          const nextBal = round2(Number(cust.creditBalance || 0) - reverseAmt);
          await db.customers.update(cust.id, { creditBalance: nextBal, updatedAt: now });
          await db.khataLedger.put({
            id: generateId('kht'),
            partyType: 'customer',
            partyId: cust.id,
            partyName: cust.name,
            type: 'return_adjust',
            amount: reverseAmt,
            balanceAfter: nextBal,
            paymentMode: 'Void Reversal',
            referenceId: liveSale.id,
            referenceNumber: liveSale.invoiceNumber,
            notes: `Voided ${liveSale.invoiceNumber}: ${reason}`,
            createdAt: now,
            createdBy: user?.name || 'Admin',
          });
        }
      }

      await db.sales.update(liveSale.id, {
        status: 'voided',
        notes: `${liveSale.notes ? liveSale.notes + ' | ' : ''}VOIDED by ${user?.name || 'Admin'}: ${reason}`,
      });

      return { ok: true };
    }
  );
}
