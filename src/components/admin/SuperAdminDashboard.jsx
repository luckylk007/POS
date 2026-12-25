import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  X,
  Lock,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  superAdminChangePassword,
  superAdminCreateStore,
  superAdminListStores,
  superAdminResetStorePassword,
  superAdminUpdateSubscription,
} from '../../services/mysqlSyncService';
import { daysUntil, formatDate } from '../../utils/formatters';

function addDaysToDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function SuperAdminDashboard() {
  const { superAdmin, logoutSuperAdmin, addToast } = useApp();
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    storeCode: '',
    storeName: '',
    ownerName: '',
    ownerPhone: '',
    ownerEmail: '',
    planName: 'Yearly',
    subscriptionExpiresAt: addDaysToDate(365),
    adminUsername: '',
    adminPassword: '',
    notes: '',
  });

  const [editSubStore, setEditSubStore] = useState(null);
  const [subForm, setSubForm] = useState({
    status: 'active',
    planName: 'Yearly',
    subscriptionExpiresAt: '',
    notes: '',
  });

  const [resetStore, setResetStore] = useState(null);
  const [resetPass, setResetPass] = useState('');

  const [changeMyPassOpen, setChangeMyPassOpen] = useState(false);
  const [myPassForm, setMyPassForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });

  const loadStores = useCallback(async () => {
    setLoading(true);
    try {
      const res = await superAdminListStores();
      setStores(res.stores || []);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  const stats = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expiredOrSuspended = 0;
    for (const s of stores) {
      const days = daysUntil(s.subscriptionExpiresAt);
      if (s.status !== 'active' || (days !== null && days < 0)) {
        expiredOrSuspended += 1;
      } else {
        active += 1;
        if (days !== null && days <= 15) expiringSoon += 1;
      }
    }
    return { total: stores.length, active, expiringSoon, expiredOrSuspended };
  }, [stores]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stores;
    return stores.filter(
      (s) =>
        s.storeName.toLowerCase().includes(q) ||
        s.storeCode.toLowerCase().includes(q) ||
        (s.ownerName || '').toLowerCase().includes(q) ||
        (s.ownerPhone || '').toLowerCase().includes(q)
    );
  }, [stores, search]);

  const handleCreateStore = async (e) => {
    e.preventDefault();
    try {
      await superAdminCreateStore(createForm);
      addToast(`Created store ${createForm.storeCode} (${createForm.storeName})!`, 'success');
      setCreateOpen(false);
      setCreateForm({
        storeCode: '',
        storeName: '',
        ownerName: '',
        ownerPhone: '',
        ownerEmail: '',
        planName: 'Yearly',
        subscriptionExpiresAt: addDaysToDate(365),
        adminUsername: '',
        adminPassword: '',
        notes: '',
      });
      loadStores();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleUpdateSubscription = async (e) => {
    e.preventDefault();
    if (!editSubStore) return;
    try {
      await superAdminUpdateSubscription({
        storeId: editSubStore.id,
        ...subForm,
      });
      addToast(`Subscription updated for ${editSubStore.storeName}.`, 'success');
      setEditSubStore(null);
      loadStores();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleResetStorePass = async (e) => {
    e.preventDefault();
    if (!resetStore) return;
    try {
      await superAdminResetStorePassword({
        storeId: resetStore.id,
        newPassword: resetPass,
      });
      addToast(`Reset Admin password for ${resetStore.storeName}.`, 'success');
      setResetStore(null);
      setResetPass('');
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleChangeMyPass = async (e) => {
    e.preventDefault();
    if (myPassForm.newPassword !== myPassForm.confirm) {
      addToast('New password and confirmation do not match.', 'error');
      return;
    }
    try {
      await superAdminChangePassword({
        currentPassword: myPassForm.currentPassword,
        newPassword: myPassForm.newPassword,
      });
      addToast('Super Admin password updated.', 'success');
      setChangeMyPassOpen(false);
      setMyPassForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F6FA] text-[#222026]">
      {/* Top Bar */}
      <header className="bg-[#222026] px-4 sm:px-8 py-4 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/10">
              <Sparkles className="h-5 w-5 text-[#DBD3F5]" />
            </div>
            <div>
              <h1 className="text-base font-bold">Super Admin Subscription Console</h1>
              <p className="text-[11px] text-[#A09EAB]">
                Signed in as <b>{superAdmin?.username}</b> • Privacy Isolated (No access to store sales or inventory)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setChangeMyPassOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
            >
              <Lock className="h-3.5 w-3.5 text-[#DBD3F5]" /> Change Password
            </button>
            <button
              onClick={logoutSuperAdmin}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 px-3.5 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/30"
            >
              <LogOut className="h-3.5 w-3.5" /> Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl p-4 sm:p-6 space-y-5 animate-page-enter">
        {/* Privacy Guarantee Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DBD3F5] bg-[#F4F2FC] px-4 py-3 text-xs text-[#222026]">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#877FC1] shrink-0" />
            <span>
              <b>Strict Store Data Isolation:</b> Super Admin manages store licenses & password resets only. Store products, invoices, customers, and Khata are strictly private to each store.
            </span>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-2xl border border-[#ECECEF] bg-white p-4">
            <div className="text-xs font-semibold text-[#8E8D94]">Total Stores</div>
            <div className="mt-1 text-2xl font-extrabold">{stats.total}</div>
          </div>
          <div className="rounded-2xl border border-[#ECECEF] bg-white p-4">
            <div className="text-xs font-semibold text-emerald-600">Active Subscriptions</div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-700">{stats.active}</div>
          </div>
          <div className="rounded-2xl border border-[#ECECEF] bg-white p-4">
            <div className="text-xs font-semibold text-amber-600">Expiring (≤15d)</div>
            <div className="mt-1 text-2xl font-extrabold text-amber-700">{stats.expiringSoon}</div>
          </div>
          <div className="rounded-2xl border border-[#ECECEF] bg-white p-4">
            <div className="text-xs font-semibold text-rose-600">Expired / Suspended</div>
            <div className="mt-1 text-2xl font-extrabold text-rose-700">
              {stats.expiredOrSuspended}
            </div>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search stores by code, name, owner, phone..."
            className="w-full sm:w-80 rounded-2xl border border-[#DCDCE2] bg-white px-4 py-2 text-xs focus:border-[#877FC1] focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              onClick={loadStores}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-[#DCDCE2] bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#222026] px-4 py-2 text-xs font-bold text-white hover:bg-[#34313C]"
            >
              <Plus className="h-4 w-4 text-[#DBD3F5]" /> Add New Store
            </button>
          </div>
        </div>

        {/* Stores Table */}
        <div className="overflow-hidden rounded-[24px] border border-[#ECECEF] bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#ECECEF] bg-[#F8F8FC] text-[11px] font-bold uppercase text-[#8E8D94]">
                <tr>
                  <th className="px-4 py-3">Store</th>
                  <th className="px-4 py-3">Owner / Admin</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Expires On</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F2F6]">
                {filtered.map((s) => {
                  const days = daysUntil(s.subscriptionExpiresAt);
                  const expired = days !== null && days < 0;
                  const active = s.status === 'active' && !expired;
                  return (
                    <tr key={s.id} className="hover:bg-[#F5F6FA]/70">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EDE9FA] text-[#222026]">
                            <Building2 className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="font-bold text-[#222026]">{s.storeName}</div>
                            <div className="font-mono text-[11px] text-[#877FC1] font-bold">
                              Code: {s.storeCode}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold">{s.ownerName || '—'}</div>
                        <div className="text-[11px] text-[#8E8D94]">
                          Login: <b>{s.adminUser?.name || '—'}</b>
                          {s.ownerPhone ? ` • ${s.ownerPhone}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-semibold">{s.planName}</td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold">{formatDate(s.subscriptionExpiresAt)}</div>
                        <div
                          className={`text-[11px] font-semibold ${
                            expired
                              ? 'text-rose-600'
                              : days !== null && days <= 15
                              ? 'text-amber-600'
                              : 'text-emerald-600'
                          }`}
                        >
                          {expired ? `Expired ${Math.abs(days)}d ago` : `${days} days left`}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {active ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" /> ACTIVE
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold text-rose-800">
                            <ShieldAlert className="h-3 w-3" />{' '}
                            {s.status === 'suspended' ? 'SUSPENDED' : 'EXPIRED'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right space-x-2">
                        <button
                          onClick={() => {
                            setEditSubStore(s);
                            setSubForm({
                              status: s.status,
                              planName: s.planName || 'Yearly',
                              subscriptionExpiresAt: s.subscriptionExpiresAt,
                              notes: s.notes || '',
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#EDE9FA] px-2.5 py-1.5 font-bold text-[#222026] hover:bg-[#DBD3F5]"
                        >
                          <Calendar className="h-3.5 w-3.5" /> Manage Plan
                        </button>
                        <button
                          onClick={() => {
                            setResetStore(s);
                            setResetPass('');
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#DCDCE2] bg-white px-2.5 py-1.5 font-semibold text-[#222026] hover:bg-slate-50"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-[#877FC1]" /> Reset Password
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-[#8E8D94]">
                      No stores found. Click <b>Add New Store</b> to onboard your first client.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* Create Store Modal */}
      {createOpen && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateStore}
            className="animate-modal-pop max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Onboard New Store Subscription</h3>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Store Code * (Unique)</label>
                <input
                  type="text"
                  required
                  value={createForm.storeCode}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, storeCode: e.target.value.toUpperCase() }))
                  }
                  placeholder="e.g., LC002"
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2 font-mono uppercase"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Store Name *</label>
                <input
                  type="text"
                  required
                  value={createForm.storeName}
                  onChange={(e) => setCreateForm((f) => ({ ...f, storeName: e.target.value }))}
                  placeholder="e.g., Gupta General Store"
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Owner Name</label>
                <input
                  type="text"
                  value={createForm.ownerName}
                  onChange={(e) => setCreateForm((f) => ({ ...f, ownerName: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Phone</label>
                <input
                  type="text"
                  value={createForm.ownerPhone}
                  onChange={(e) => setCreateForm((f) => ({ ...f, ownerPhone: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Email</label>
                <input
                  type="email"
                  value={createForm.ownerEmail}
                  onChange={(e) => setCreateForm((f) => ({ ...f, ownerEmail: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Subscription Plan</label>
                <select
                  value={createForm.planName}
                  onChange={(e) => {
                    const p = e.target.value;
                    const days = p === 'Trial' ? 14 : p === 'Monthly' ? 30 : 365;
                    setCreateForm((f) => ({
                      ...f,
                      planName: p,
                      subscriptionExpiresAt: addDaysToDate(days),
                    }));
                  }}
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
                >
                  <option value="Yearly">Yearly (365 days)</option>
                  <option value="Monthly">Monthly (30 days)</option>
                  <option value="Trial">Trial (14 days)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">Expiry Date *</label>
                <input
                  type="date"
                  required
                  value={createForm.subscriptionExpiresAt}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, subscriptionExpiresAt: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#F5F6FA] p-3.5">
              <div>
                <label className="mb-1 block font-semibold">Store Admin Username *</label>
                <input
                  type="text"
                  required
                  value={createForm.adminUsername}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, adminUsername: e.target.value }))
                  }
                  placeholder="Owner login username"
                  className="w-full rounded-xl border border-[#DCDCE2] bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Initial Password * (4+ chars)</label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={createForm.adminPassword}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, adminPassword: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#DCDCE2] bg-white px-3 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl border border-[#DCDCE2] px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#222026] px-5 py-2 font-bold text-white"
              >
                Create Store
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manage Subscription Modal */}
      {editSubStore && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleUpdateSubscription}
            className="animate-modal-pop w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                Manage Subscription — {editSubStore.storeName}
              </h3>
              <button type="button" onClick={() => setEditSubStore(null)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Status</label>
                <select
                  value={subForm.status}
                  onChange={(e) => setSubForm((f) => ({ ...f, status: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended (Lock Access)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">Plan Name</label>
                <input
                  type="text"
                  value={subForm.planName}
                  onChange={(e) => setSubForm((f) => ({ ...f, planName: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold">Expiry Date</label>
              <input
                type="date"
                required
                value={subForm.subscriptionExpiresAt}
                onChange={(e) =>
                  setSubForm((f) => ({ ...f, subscriptionExpiresAt: e.target.value }))
                }
                className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
              />
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSubForm((f) => ({ ...f, subscriptionExpiresAt: addDaysToDate(30), status: 'active' }))
                  }
                  className="rounded-lg bg-[#EDE9FA] px-2.5 py-1 font-bold text-[#222026]"
                >
                  +30 Days from Today
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSubForm((f) => ({ ...f, subscriptionExpiresAt: addDaysToDate(365), status: 'active' }))
                  }
                  className="rounded-lg bg-[#EDE9FA] px-2.5 py-1 font-bold text-[#222026]"
                >
                  +1 Year from Today
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold">Notes</label>
              <input
                type="text"
                value={subForm.notes}
                onChange={(e) => setSubForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Payment ref / renewal notes"
                className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditSubStore(null)}
                className="rounded-xl border border-[#DCDCE2] px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#222026] px-5 py-2 font-bold text-white"
              >
                Save Plan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Store Admin Password Modal */}
      {resetStore && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleResetStorePass}
            className="animate-modal-pop w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Reset Owner Password</h3>
              <button type="button" onClick={() => setResetStore(null)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>
            <p className="text-[#6F6D78]">
              Set a new Admin password for <b>{resetStore.storeName}</b> ({resetStore.storeCode}).
              Login username: <b>{resetStore.adminUser?.name}</b>
            </p>
            <input
              type="password"
              required
              minLength={4}
              autoFocus
              value={resetPass}
              onChange={(e) => setResetPass(e.target.value)}
              placeholder="New Password (4+ chars)"
              className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2.5 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetStore(null)}
                className="rounded-xl border border-[#DCDCE2] px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#222026] px-5 py-2 font-bold text-white"
              >
                Reset Password
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Change Super Admin Password Modal */}
      {changeMyPassOpen && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleChangeMyPass}
            className="animate-modal-pop w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Change Super Admin Password</h3>
              <button type="button" onClick={() => setChangeMyPassOpen(false)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>
            <input
              type="password"
              required
              value={myPassForm.currentPassword}
              onChange={(e) => setMyPassForm((f) => ({ ...f, currentPassword: e.target.value }))}
              placeholder="Current Password"
              className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              minLength={6}
              value={myPassForm.newPassword}
              onChange={(e) => setMyPassForm((f) => ({ ...f, newPassword: e.target.value }))}
              placeholder="New Password (6+ chars)"
              className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              minLength={6}
              value={myPassForm.confirm}
              onChange={(e) => setMyPassForm((f) => ({ ...f, confirm: e.target.value }))}
              placeholder="Confirm New Password"
              className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setChangeMyPassOpen(false)}
                className="rounded-xl border border-[#DCDCE2] px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#222026] px-5 py-2 font-bold text-white"
              >
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
