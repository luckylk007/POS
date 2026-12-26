import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BookOpen,
  MessageCircle,
  Plus,
  Search,
  Wallet,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeft,
} from 'lucide-react';
import { db, generateId } from '../../db/db';
import { useApp } from '../../context/AppContext';
import { buildWhatsAppReminderUrl, formatCurrency, formatDateTime } from '../../utils/formatters';
import { round2 } from '../../utils/posCalculations';

export default function KhataLedgerView() {
  const { activeUser, settings, addToast } = useApp();
  const [partyTab, setPartyTab] = useState('customer'); // 'customer' | 'supplier'
  const [search, setSearch] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState('');

  const [addPartyOpen, setAddPartyOpen] = useState(false);
  const [partyForm, setPartyForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    gstin: '',
    priceTier: 'retail',
    openingBalance: 0,
  });

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paymentNotes, setPaymentNotes] = useState('');

  const customers = useLiveQuery(() => db.customers.toArray(), [], []);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], []);
  const ledger = useLiveQuery(
    () => db.khataLedger.orderBy('createdAt').reverse().toArray(),
    [],
    []
  );

  const parties = partyTab === 'customer' ? customers : suppliers;

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parties.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q) ||
        (p.gstin || '').toLowerCase().includes(q)
    );
  }, [parties, search]);

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === selectedPartyId) || null,
    [parties, selectedPartyId]
  );

  const partyLedger = useMemo(() => {
    if (!selectedParty) return [];
    return ledger.filter(
      (l) => l.partyType === partyTab && l.partyId === selectedParty.id
    );
  }, [ledger, selectedParty, partyTab]);

  const totalOutstanding = useMemo(() => {
    return round2(
      parties.reduce(
        (s, p) => s + Number(partyTab === 'customer' ? p.creditBalance : p.payableBalance || 0),
        0
      )
    );
  }, [parties, partyTab]);

  const sym = settings.currencySymbol || '₹';

  const handleCreateParty = async (e) => {
    e.preventDefault();
    if (!partyForm.name.trim()) return;
    const now = new Date().toISOString();
    const opening = round2(Number(partyForm.openingBalance || 0));
    const id = generateId(partyTab === 'customer' ? 'cust' : 'sup');

    if (partyTab === 'customer') {
      await db.customers.put({
        id,
        name: partyForm.name.trim(),
        phone: partyForm.phone.trim(),
        email: partyForm.email.trim(),
        address: partyForm.address.trim(),
        gstin: partyForm.gstin.trim(),
        priceTier: partyForm.priceTier,
        creditBalance: opening,
        storeCredit: 0,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      await db.suppliers.put({
        id,
        name: partyForm.name.trim(),
        phone: partyForm.phone.trim(),
        email: partyForm.email.trim(),
        address: partyForm.address.trim(),
        gstin: partyForm.gstin.trim(),
        payableBalance: opening,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (opening > 0) {
      await db.khataLedger.put({
        id: generateId('kht'),
        partyType: partyTab,
        partyId: id,
        partyName: partyForm.name.trim(),
        type: 'opening_balance',
        amount: opening,
        balanceAfter: opening,
        paymentMode: 'Opening',
        referenceId: '',
        referenceNumber: 'OPENING',
        notes: 'Opening balance',
        createdAt: now,
        createdBy: activeUser?.name || 'Admin',
      });
    }

    setSelectedPartyId(id);
    setAddPartyOpen(false);
    setPartyForm({
      name: '',
      phone: '',
      email: '',
      address: '',
      gstin: '',
      priceTier: 'retail',
      openingBalance: 0,
    });
    addToast(`${partyTab === 'customer' ? 'Customer' : 'Supplier'} added.`, 'success');
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!selectedParty) return;
    const amt = round2(Number(paymentAmount || 0));
    if (amt <= 0) {
      addToast('Enter a valid payment amount.', 'error');
      return;
    }

    const now = new Date().toISOString();
    const table = partyTab === 'customer' ? db.customers : db.suppliers;
    const field = partyTab === 'customer' ? 'creditBalance' : 'payableBalance';

    await db.transaction('rw', [table, db.khataLedger], async () => {
      const live = await table.get(selectedParty.id);
      const nextBal = round2(Number(live[field] || 0) - amt);
      await table.update(live.id, { [field]: nextBal, updatedAt: now });
      await db.khataLedger.put({
        id: generateId('kht'),
        partyType: partyTab,
        partyId: live.id,
        partyName: live.name,
        type: partyTab === 'customer' ? 'payment_received' : 'payment_made',
        amount: amt,
        balanceAfter: nextBal,
        paymentMode,
        referenceId: '',
        referenceNumber: `PAY-${Date.now().toString().slice(-6)}`,
        notes: paymentNotes || 'Khata Settlement',
        createdAt: now,
        createdBy: activeUser?.name || 'Admin',
      });
    });

    setPaymentModalOpen(false);
    setPaymentAmount('');
    setPaymentNotes('');
    addToast(`Recorded payment of ${formatCurrency(amt, sym)}`, 'success');
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setPartyTab('customer');
              setSelectedPartyId('');
            }}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              partyTab === 'customer'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Customer Khata (Udhaar) • {customers.length}
          </button>
          <button
            onClick={() => {
              setPartyTab('supplier');
              setSelectedPartyId('');
            }}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              partyTab === 'supplier'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Supplier Ledger (Payables) • {suppliers.length}
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">
            Total {partyTab === 'customer' ? 'Receivable' : 'Payable'}:{' '}
            <b>{formatCurrency(totalOutstanding, sym)}</b>
          </div>
          <button
            onClick={() => setAddPartyOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> Add {partyTab === 'customer' ? 'Customer' : 'Supplier'}
          </button>
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-12">
        {/* Left List */}
        <div
          className={`${
            selectedParty ? 'hidden lg:flex' : 'flex'
          } flex-col min-h-0 rounded-2xl border border-slate-200 bg-white overflow-hidden lg:col-span-5`}
        >
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${partyTab} by name, phone, GSTIN...`}
                className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredParties.map((p) => {
              const bal = Number(partyTab === 'customer' ? p.creditBalance : p.payableBalance || 0);
              const isSelected = p.id === selectedPartyId;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedPartyId(p.id)}
                  className={`flex w-full items-center justify-between p-3.5 text-left transition ${
                    isSelected ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {p.phone || 'No phone'}
                      {partyTab === 'customer' && p.priceTier && (
                        <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase font-semibold">
                          {p.priceTier}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-sm font-extrabold ${
                        bal > 0 ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    >
                      {formatCurrency(bal, sym)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {bal > 0 ? (partyTab === 'customer' ? 'To Collect' : 'To Pay') : 'Settled'}
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredParties.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-400">No records found.</div>
            )}
          </div>
        </div>

        {/* Right Detail & Ledger */}
        <div
          className={`${
            selectedParty ? 'flex' : 'hidden lg:flex'
          } flex-col min-h-0 rounded-2xl border border-slate-200 bg-white overflow-hidden lg:col-span-7`}
        >
          {!selectedParty ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-slate-400">
              <BookOpen className="mb-2 h-10 w-10 opacity-30" />
              <p className="text-sm font-medium">
                Select a {partyTab} to view their Khata ledger & record payments
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 p-3.5 sm:p-4">
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedPartyId('')}
                    className="lg:hidden mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700"
                    title="Back to list"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 truncate">{selectedParty.name}</h3>
                    <p className="text-xs text-slate-500">
                      {selectedParty.phone} {selectedParty.address ? `• ${selectedParty.address}` : ''}
                      {selectedParty.gstin ? ` • GSTIN: ${selectedParty.gstin}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {partyTab === 'customer' &&
                    Number(selectedParty.creditBalance) > 0 &&
                    selectedParty.phone && (
                      <a
                        href={buildWhatsAppReminderUrl(
                          selectedParty.phone,
                          selectedParty.name,
                          selectedParty.creditBalance,
                          settings.storeName,
                          sym
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-4 w-4" /> WhatsApp Reminder
                      </a>
                    )}
                  <button
                    onClick={() => {
                      const bal =
                        partyTab === 'customer'
                          ? selectedParty.creditBalance
                          : selectedParty.payableBalance;
                      setPaymentAmount(bal > 0 ? String(bal) : '');
                      setPaymentModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Wallet className="h-4 w-4" />{' '}
                    {partyTab === 'customer' ? 'Receive Payment' : 'Pay Supplier'}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 font-semibold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Entry</th>
                      <th className="px-4 py-2.5">Ref / Mode</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                      <th className="px-4 py-2.5 text-right">Balance After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {partyLedger.map((entry) => {
                      const isReduction =
                        entry.type === 'payment_received' ||
                        entry.type === 'payment_made' ||
                        entry.type === 'return_adjust';
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 text-slate-500">
                            {formatDateTime(entry.createdAt)}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                              {isReduction ? (
                                <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <ArrowUpRight className="h-3.5 w-3.5 text-rose-600" />
                              )}
                              <span>{entry.type.replace('_', ' ').toUpperCase()}</span>
                            </div>
                            {entry.notes && (
                              <div className="text-[11px] text-slate-400">{entry.notes}</div>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="font-mono">{entry.referenceNumber}</span> •{' '}
                            {entry.paymentMode}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-bold ${
                              isReduction ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {isReduction ? '-' : '+'}
                            {formatCurrency(entry.amount, sym)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-slate-800">
                            {formatCurrency(entry.balanceAfter, sym)}
                          </td>
                        </tr>
                      );
                    })}
                    {partyLedger.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                          No Khata transactions yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add Party Modal */}
      {addPartyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateParty}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">
                Add New {partyTab === 'customer' ? 'Customer' : 'Supplier'}
              </h3>
              <button type="button" onClick={() => setAddPartyOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Full / Business Name *</label>
              <input
                type="text"
                required
                value={partyForm.name}
                onChange={(e) => setPartyForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">Phone (for WhatsApp)</label>
                <input
                  type="text"
                  value={partyForm.phone}
                  onChange={(e) => setPartyForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">GSTIN (Optional)</label>
                <input
                  type="text"
                  value={partyForm.gstin}
                  onChange={(e) => setPartyForm((f) => ({ ...f, gstin: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Address</label>
              <input
                type="text"
                value={partyForm.address}
                onChange={(e) => setPartyForm((f) => ({ ...f, address: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              {partyTab === 'customer' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold">Default Price Tier</label>
                  <select
                    value={partyForm.priceTier}
                    onChange={(e) => setPartyForm((f) => ({ ...f, priceTier: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="retail">Retail</option>
                    <option value="wholesale">Wholesale</option>
                    <option value="vip">VIP</option>
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold">Opening Balance ({sym})</label>
                <input
                  type="number"
                  step="0.01"
                  value={partyForm.openingBalance}
                  onChange={(e) => setPartyForm((f) => ({ ...f, openingBalance: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddPartyOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Payment Modal */}
      {paymentModalOpen && selectedParty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">
                {partyTab === 'customer' ? 'Receive Khata Payment' : 'Record Supplier Payment'}
              </h3>
              <button type="button" onClick={() => setPaymentModalOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="text-xs text-slate-600">
              Party: <b>{selectedParty.name}</b>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Amount ({sym}) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                autoFocus
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Payment Mode</label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI / Bank Transfer</option>
                <option value="Card">Card</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Notes</label>
              <input
                type="text"
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
                placeholder="Receipt / transaction ref"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white"
              >
                Save Payment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
