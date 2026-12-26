import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Calculator, Lock, Plus, Trash2, Unlock, Download } from 'lucide-react';
import { db, generateId } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { exportToCsv, formatCurrency, formatDateTime, getTodayDateStr } from '../../utils/formatters';
import { round2 } from '../../utils/posCalculations';

export default function EodRegisterView() {
  const { activeUser, settings, addToast } = useApp();
  const today = getTodayDateStr();
  const sym = settings.currencySymbol || '₹';

  const [openingCashInput, setOpeningCashInput] = useState('1000');
  const [expenseDesc, setExpenseDesc] = useState('');
  const [expenseAmt, setExpenseAmt] = useState('');
  const [countedCashInput, setCountedCashInput] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [eodStatusFilter, setEodStatusFilter] = useState('all'); // 'all' | 'open' | 'closed' | 'discrepancy'
  const [eodDateFilter, setEodDateFilter] = useState('');
  const [selectedEodIds, setSelectedEodIds] = useState([]);

  const registers = useLiveQuery(
    () => db.eodRegisters.orderBy('date').reverse().toArray(),
    [],
    []
  );
  const sales = useLiveQuery(
    () => db.sales.filter((s) => s.status !== 'voided').toArray(),
    [],
    []
  );
  const returns = useLiveQuery(() => db.saleReturns.toArray(), [], []);
  const khata = useLiveQuery(() => db.khataLedger.toArray(), [], []);

  const todayRegister = useMemo(
    () => registers.find((r) => r.date === today) || null,
    [registers, today]
  );

  // Live figures for today
  const todayStats = useMemo(() => {
    const todaySales = sales.filter((s) => (s.createdAt || '').slice(0, 10) === today);
    let cashSales = 0;
    for (const s of todaySales) {
      const cashPaid = (s.payments || [])
        .filter((p) => p.mode === 'Cash')
        .reduce((a, p) => a + Number(p.amount || 0), 0);
      cashSales += Math.max(0, cashPaid - Number(s.changeGiven || 0));
    }

    const cashRefunds = returns
      .filter((r) => (r.createdAt || '').slice(0, 10) === today && r.refundMode === 'Cash')
      .reduce((a, r) => a + Number(r.totalRefund || 0), 0);

    const cashKhataIn = khata
      .filter(
        (k) =>
          (k.createdAt || '').slice(0, 10) === today &&
          k.type === 'payment_received' &&
          k.paymentMode === 'Cash'
      )
      .reduce((a, k) => a + Number(k.amount || 0), 0);

    const cashSupplierOut = khata
      .filter(
        (k) =>
          (k.createdAt || '').slice(0, 10) === today &&
          k.type === 'payment_made' &&
          k.paymentMode === 'Cash'
      )
      .reduce((a, k) => a + Number(k.amount || 0), 0);

    return {
      cashSales: round2(cashSales),
      cashRefunds: round2(cashRefunds),
      cashKhataIn: round2(cashKhataIn),
      cashSupplierOut: round2(cashSupplierOut),
    };
  }, [sales, returns, khata, today]);

  const expensesTotal = round2(
    (todayRegister?.expenses || []).reduce((s, e) => s + Number(e.amount || 0), 0)
  );
  const expectedCash = round2(
    Number(todayRegister?.openingCash || 0) +
      todayStats.cashSales +
      todayStats.cashKhataIn -
      todayStats.cashRefunds -
      todayStats.cashSupplierOut -
      expensesTotal
  );

  const handleOpenRegister = async (e) => {
    e.preventDefault();
    const opening = round2(Number(openingCashInput || 0));
    await db.eodRegisters.put({
      id: generateId('eod'),
      date: today,
      openingCash: opening,
      cashSales: todayStats.cashSales,
      cashRefunds: todayStats.cashRefunds,
      cashKhataIn: todayStats.cashKhataIn,
      cashSupplierOut: todayStats.cashSupplierOut,
      expenses: [],
      expensesTotal: 0,
      expectedCash: round2(opening + todayStats.cashSales),
      actualCountedCash: null,
      discrepancy: 0,
      status: 'open',
      notes: '',
      closedBy: '',
      openedAt: new Date().toISOString(),
      closedAt: '',
    });
    addToast(`Cash drawer opened for ${today}`, 'success');
  };

  const handleAddExpense = async (e) => {
    e.preventDefault();
    if (!todayRegister || !expenseDesc.trim() || Number(expenseAmt) <= 0) return;
    const nextExpenses = [
      ...(todayRegister.expenses || []),
      {
        id: generateId('exp'),
        description: expenseDesc.trim(),
        amount: round2(Number(expenseAmt)),
        createdAt: new Date().toISOString(),
      },
    ];
    await db.eodRegisters.update(todayRegister.id, {
      expenses: nextExpenses,
      expensesTotal: round2(nextExpenses.reduce((s, x) => s + Number(x.amount), 0)),
    });
    setExpenseDesc('');
    setExpenseAmt('');
    addToast('Drawer expense logged.', 'info');
  };

  const handleDeleteExpense = async (expId) => {
    if (!todayRegister) return;
    const nextExpenses = (todayRegister.expenses || []).filter((x) => x.id !== expId);
    await db.eodRegisters.update(todayRegister.id, {
      expenses: nextExpenses,
      expensesTotal: round2(nextExpenses.reduce((s, x) => s + Number(x.amount), 0)),
    });
  };

  const handleCloseRegister = async (e) => {
    e.preventDefault();
    if (!todayRegister) return;
    const actual = round2(Number(countedCashInput || 0));
    const discrepancy = round2(actual - expectedCash);

    await db.eodRegisters.update(todayRegister.id, {
      cashSales: todayStats.cashSales,
      cashRefunds: todayStats.cashRefunds,
      cashKhataIn: todayStats.cashKhataIn,
      cashSupplierOut: todayStats.cashSupplierOut,
      expensesTotal,
      expectedCash,
      actualCountedCash: actual,
      discrepancy,
      status: 'closed',
      notes: closeNotes,
      closedBy: activeUser?.name || 'Admin',
      closedAt: new Date().toISOString(),
    });
    addToast('End-of-Day register closed and reconciled.', 'success');
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Today's Drawer Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <Calculator className="h-5 w-5 text-indigo-600" />
              <span>Today's Register ({today})</span>
            </div>
            {todayRegister && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                  todayRegister.status === 'open'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {todayRegister.status === 'open' ? (
                  <>
                    <Unlock className="h-3.5 w-3.5" /> OPEN
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5" /> CLOSED
                  </>
                )}
              </span>
            )}
          </div>

          {!todayRegister ? (
            <form onSubmit={handleOpenRegister} className="space-y-4 py-4">
              <p className="text-sm text-slate-600">
                Open today's cash drawer to start tracking cash sales, expenses, and EOD reconciliation.
              </p>
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Opening Cash Float ({sym})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={openingCashInput}
                    onChange={(e) => setOpeningCashInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Open Register
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Opening Float</div>
                  <div className="mt-1 text-sm font-bold">
                    {formatCurrency(todayRegister.openingCash, sym)}
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-50 p-3">
                  <div className="text-emerald-700">+ Cash Sales</div>
                  <div className="mt-1 text-sm font-bold text-emerald-900">
                    {formatCurrency(todayStats.cashSales, sym)}
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-50 p-3">
                  <div className="text-emerald-700">+ Cash Khata In</div>
                  <div className="mt-1 text-sm font-bold text-emerald-900">
                    {formatCurrency(todayStats.cashKhataIn, sym)}
                  </div>
                </div>
                <div className="rounded-xl bg-rose-50 p-3">
                  <div className="text-rose-700">- Cash Refunds</div>
                  <div className="mt-1 text-sm font-bold text-rose-900">
                    {formatCurrency(todayStats.cashRefunds, sym)}
                  </div>
                </div>
                <div className="rounded-xl bg-rose-50 p-3">
                  <div className="text-rose-700">- Petty Expenses</div>
                  <div className="mt-1 text-sm font-bold text-rose-900">
                    {formatCurrency(expensesTotal, sym)}
                  </div>
                </div>
                <div className="rounded-xl bg-indigo-50 p-3">
                  <div className="text-indigo-700 font-semibold">Expected Drawer</div>
                  <div className="mt-1 text-base font-extrabold text-indigo-900">
                    {formatCurrency(expectedCash, sym)}
                  </div>
                </div>
              </div>

              {/* Petty Expenses */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <h4 className="text-xs font-bold text-slate-700">Drawer Cash Expenses</h4>
                {todayRegister.status === 'open' && (
                  <form onSubmit={handleAddExpense} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={expenseDesc}
                      onChange={(e) => setExpenseDesc(e.target.value)}
                      placeholder="Expense description (e.g., Tea, Freight)"
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex gap-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={expenseAmt}
                        onChange={(e) => setExpenseAmt(e.target.value)}
                        placeholder="Amt"
                        className="flex-1 sm:w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-white shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  </form>
                )}
                <div className="space-y-1 max-h-32 overflow-y-auto text-xs">
                  {(todayRegister.expenses || []).map((ex) => (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5"
                    >
                      <span>{ex.description}</span>
                      <div className="flex items-center gap-2">
                        <b>{formatCurrency(ex.amount, sym)}</b>
                        {todayRegister.status === 'open' && (
                          <button
                            onClick={() => handleDeleteExpense(ex.id)}
                            className="text-rose-500 hover:text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {(!todayRegister.expenses || todayRegister.expenses.length === 0) && (
                    <p className="text-slate-400">No expenses logged today.</p>
                  )}
                </div>
              </div>

              {/* Close Register Form */}
              {todayRegister.status === 'open' ? (
                <form
                  onSubmit={handleCloseRegister}
                  className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Actual Counted Drawer Cash ({sym}) *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={countedCashInput}
                        onChange={(e) => setCountedCashInput(e.target.value)}
                        placeholder={String(expectedCash)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Closing Notes / Discrepancy Reason
                      </label>
                      <input
                        type="text"
                        value={closeNotes}
                        onChange={(e) => setCloseNotes(e.target.value)}
                        placeholder="Optional closing note"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  {countedCashInput !== '' && (
                    <div className="text-xs font-bold">
                      Projected Discrepancy:{' '}
                      <span
                        className={
                          round2(Number(countedCashInput) - expectedCash) === 0
                            ? 'text-emerald-700'
                            : 'text-rose-600'
                        }
                      >
                        {formatCurrency(round2(Number(countedCashInput) - expectedCash), sym)}
                      </span>
                    </div>
                  )}
                  <button
                    type="submit"
                    className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
                  >
                    Close & Reconcile Day
                  </button>
                </form>
              ) : (
                <div className="rounded-xl bg-slate-100 p-4 text-xs space-y-1">
                  <div>
                    Closed by <b>{todayRegister.closedBy}</b> at{' '}
                    {formatDateTime(todayRegister.closedAt)}
                  </div>
                  <div>
                    Counted Cash: <b>{formatCurrency(todayRegister.actualCountedCash, sym)}</b> •
                    Discrepancy:{' '}
                    <b
                      className={
                        todayRegister.discrepancy === 0 ? 'text-emerald-700' : 'text-rose-600'
                      }
                    >
                      {formatCurrency(todayRegister.discrepancy, sym)}
                    </b>
                  </div>
                  {todayRegister.notes && <div>Notes: {todayRegister.notes}</div>}
                </div>
              )}
            </>
          )}
        </div>

        {/* Past EOD Logs */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-slate-900 text-sm">Past Register Closings</h3>
            <button
              type="button"
              onClick={() => {
                const visible = registers.filter((r) => {
                  if (eodDateFilter && !r.date.includes(eodDateFilter)) return false;
                  if (eodStatusFilter === 'open' && r.status !== 'open') return false;
                  if (eodStatusFilter === 'closed' && r.status !== 'closed') return false;
                  if (eodStatusFilter === 'discrepancy' && Number(r.discrepancy || 0) === 0) return false;
                  return true;
                });
                const list =
                  selectedEodIds.length > 0
                    ? visible.filter((r) => selectedEodIds.includes(r.id))
                    : visible;
                if (list.length === 0) return;
                exportToCsv(
                  `OmniPOS_EOD_${today}.csv`,
                  ['Date', 'Status', 'Opening', 'Expected', 'Actual', 'Discrepancy', 'Notes'],
                  list.map((r) => [
                    r.date,
                    r.status,
                    r.openingCash,
                    r.expectedCash,
                    r.actualCountedCash ?? '',
                    r.discrepancy ?? 0,
                    r.notes || '',
                  ])
                );
                addToast(`Exported ${list.length} EOD register(s).`, 'success');
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
            >
              <Download className="h-3 w-3" /> {selectedEodIds.length > 0 ? `CSV (${selectedEodIds.length})` : 'Export CSV'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="month"
              value={eodDateFilter}
              onChange={(e) => setEodDateFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1"
            />
            <select
              value={eodStatusFilter}
              onChange={(e) => setEodStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 font-semibold"
            >
              <option value="all">All Closings</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
              <option value="discrepancy">Mismatch Only</option>
            </select>
            {eodDateFilter && (
              <button
                type="button"
                onClick={() => setEodDateFilter('')}
                className="text-[11px] font-semibold text-indigo-600 hover:underline"
              >
                All Months
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto space-y-2">
            {registers
              .filter((r) => {
                if (eodDateFilter && !r.date.includes(eodDateFilter)) return false;
                if (eodStatusFilter === 'open' && r.status !== 'open') return false;
                if (eodStatusFilter === 'closed' && r.status !== 'closed') return false;
                if (eodStatusFilter === 'discrepancy' && Number(r.discrepancy || 0) === 0) return false;
                return true;
              })
              .map((r) => (
              <div key={r.id} className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-xs">
                <input
                  type="checkbox"
                  checked={selectedEodIds.includes(r.id)}
                  onChange={() =>
                    setSelectedEodIds((prev) =>
                      prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                    )
                  }
                  className="mt-0.5 h-3.5 w-3.5 rounded shrink-0"
                />
                <div className="flex-1 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{r.date}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        r.status === 'open'
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Expected: {formatCurrency(r.expectedCash, sym)}</span>
                    <span>
                      Actual:{' '}
                      {r.actualCountedCash !== null
                        ? formatCurrency(r.actualCountedCash, sym)
                        : '—'}
                    </span>
                  </div>
                  {r.status === 'closed' && (
                    <div
                      className={`font-semibold ${
                        r.discrepancy === 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      Discrepancy: {formatCurrency(r.discrepancy, sym)}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {registers.length === 0 && (
              <p className="py-8 text-center text-xs text-slate-400">No EOD history yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
