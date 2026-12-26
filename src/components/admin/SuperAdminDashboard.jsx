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
  SlidersHorizontal,
  Trash2,
  Eye,
  EyeOff,
  Database,
  Cloud,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  DEFAULT_BACKUP_CONFIG,
  superAdminBulkUpdateStores,
  superAdminChangePassword,
  superAdminCreateStore,
  superAdminDeleteStore,
  superAdminListStores,
  superAdminResetStoreData,
  superAdminResetStorePassword,
  superAdminUpdateStoreBackupConfig,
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
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'expiring_soon' | 'expired' | 'suspended'
  const [planFilter, setPlanFilter] = useState('all'); // 'all' | 'Yearly' | 'Monthly' | 'Trial'
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);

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

  const [configStore, setConfigStore] = useState(null);
  const [backupForm, setBackupForm] = useState(DEFAULT_BACKUP_CONFIG);
  const [savingConfig, setSavingConfig] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteConfirmCode, setDeleteConfirmCode] = useState('');
  const [deletingStore, setDeletingStore] = useState(false);

  const [resetDataTarget, setResetDataTarget] = useState(null);
  const [resetDataForm, setResetDataForm] = useState({
    resetReports: true,
    stockMode: 'none', // 'none' | 'zero_qty' | 'delete_all'
    resetPurchasesKhata: false,
  });
  const [resetConfirmCode, setResetConfirmCode] = useState('');
  const [resettingData, setResettingData] = useState(false);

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
    return stores.filter((s) => {
      if (q) {
        const matchText =
          s.storeName.toLowerCase().includes(q) ||
          s.storeCode.toLowerCase().includes(q) ||
          (s.ownerName || '').toLowerCase().includes(q) ||
          (s.ownerPhone || '').toLowerCase().includes(q);
        if (!matchText) return false;
      }
      if (planFilter !== 'all' && (s.planName || '').toLowerCase() !== planFilter.toLowerCase()) {
        return false;
      }
      if (statusFilter !== 'all') {
        const days = daysUntil(s.subscriptionExpiresAt);
        const expired = days !== null && days < 0;
        const isActive = s.status === 'active' && !expired;
        if (statusFilter === 'active' && !isActive) return false;
        if (statusFilter === 'expiring_soon' && !(isActive && days !== null && days <= 15)) return false;
        if (statusFilter === 'expired' && !(s.status === 'active' && expired)) return false;
        if (statusFilter === 'suspended' && s.status !== 'suspended') return false;
      }
      return true;
    });
  }, [stores, search, statusFilter, planFilter]);

  const toggleSelectStore = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((s) => selectedIds.includes(s.id));

  const toggleSelectAllStores = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filtered.some((s) => s.id === id)));
    } else {
      const next = new Set(selectedIds);
      filtered.forEach((s) => next.add(s.id));
      setSelectedIds(Array.from(next));
    }
  };

  const handleBulkStoreOp = async (operation, label) => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await superAdminBulkUpdateStores({ storeIds: selectedIds, operation });
      addToast(res.message || `${label} applied.`, 'success');
      setSelectedIds([]);
      loadStores();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleResetStoreData = async (e) => {
    e.preventDefault();
    if (!resetDataTarget) return;
    if (resetConfirmCode.trim().toUpperCase() !== resetDataTarget.storeCode.toUpperCase()) {
      addToast(`Type ${resetDataTarget.storeCode} to confirm data reset.`, 'error');
      return;
    }
    if (!resetDataForm.resetReports && resetDataForm.stockMode === 'none' && !resetDataForm.resetPurchasesKhata) {
      addToast('Select at least Stock, Reports, or Purchases/Khata to reset.', 'error');
      return;
    }
    setResettingData(true);
    try {
      const res = await superAdminResetStoreData({
        storeId: resetDataTarget.id,
        ...resetDataForm,
      });
      addToast(res.message || 'Store data reset completed.', 'success', 5000);
      setResetDataTarget(null);
      setResetConfirmCode('');
      loadStores();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setResettingData(false);
    }
  };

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

  const openBackupConfigModal = (store) => {
    const bc = store.backupConfig || DEFAULT_BACKUP_CONFIG;
    setConfigStore(store);
    setBackupForm({
      visibility: {
        mysqlSync: Boolean(bc.visibility?.mysqlSync),
        jsonExport: Boolean(bc.visibility?.jsonExport),
        jsonImport: Boolean(bc.visibility?.jsonImport),
        googleDrive: Boolean(bc.visibility?.googleDrive),
      },
      mysqlAutoSync: bc.mysqlAutoSync !== false,
      mysqlApiBaseUrl: bc.mysqlApiBaseUrl || '',
      dailyLocalBackupEnabled: Boolean(bc.dailyLocalBackupEnabled),
      dailyLocalBackupTime: bc.dailyLocalBackupTime || '21:00',
      googleClientId: bc.googleClientId || '',
      googleDriveAutoBackupEnabled: Boolean(bc.googleDriveAutoBackupEnabled),
      googleDriveAutoPruneCount: Number(bc.googleDriveAutoPruneCount || 15),
    });
  };

  const handleSaveBackupConfig = async (e) => {
    e.preventDefault();
    if (!configStore) return;
    setSavingConfig(true);
    try {
      await superAdminUpdateStoreBackupConfig({
        storeId: configStore.id,
        backupConfig: backupForm,
      });
      addToast(`Backup & Sync options updated for ${configStore.storeName}.`, 'success');
      setConfigStore(null);
      loadStores();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDeleteStore = async (e) => {
    e.preventDefault();
    if (!deleteTarget) return;
    if (deleteConfirmCode.trim().toUpperCase() !== deleteTarget.storeCode.toUpperCase()) {
      addToast(`Type ${deleteTarget.storeCode} to confirm permanent deletion.`, 'error');
      return;
    }
    setDeletingStore(true);
    try {
      await superAdminDeleteStore({ storeId: deleteTarget.id });
      addToast(`Deleted ${deleteTarget.storeName} (${deleteTarget.storeCode}) and all its data.`, 'success');
      setDeleteTarget(null);
      setDeleteConfirmCode('');
      loadStores();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setDeletingStore(false);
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

        {/* Toolbar & Filters */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search stores by code, name, owner, phone..."
                className="w-full sm:w-72 rounded-2xl border border-[#DCDCE2] bg-white px-4 py-2 text-xs focus:border-[#877FC1] focus:outline-none"
              />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-2xl border border-[#DCDCE2] bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="expiring_soon">Expiring ≤ 15d</option>
                <option value="expired">Expired</option>
                <option value="suspended">Suspended</option>
              </select>
              <select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value)}
                className="rounded-2xl border border-[#DCDCE2] bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="all">All Plans</option>
                <option value="Yearly">Yearly</option>
                <option value="Monthly">Monthly</option>
                <option value="Trial">Trial</option>
              </select>
            </div>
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

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#877FC1] bg-[#F4F2FC] px-4 py-2.5 text-xs">
              <div className="font-bold text-[#222026]">
                {selectedIds.length} store(s) selected
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => handleBulkStoreOp('activate', 'Activate')}
                  className="rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Activate
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => handleBulkStoreOp('suspend', 'Suspend')}
                  className="rounded-xl bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  Suspend
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => handleBulkStoreOp('extend_30d', '+30 Days')}
                  className="rounded-xl bg-[#222026] px-3 py-1.5 font-bold text-white disabled:opacity-50"
                >
                  +30 Days
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => handleBulkStoreOp('extend_365d', '+1 Year')}
                  className="rounded-xl bg-[#877FC1] px-3 py-1.5 font-bold text-white disabled:opacity-50"
                >
                  +1 Year
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => handleBulkStoreOp('lock_backup_local', 'Lock Backup Tab')}
                  className="rounded-xl border border-[#DCDCE2] bg-white px-3 py-1.5 font-bold text-[#222026] disabled:opacity-50"
                >
                  Backup: Daily Local Only
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="rounded-xl px-2.5 py-1.5 font-semibold text-[#6F6D78] hover:text-[#222026]"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Mobile Store Cards (< md) */}
        <div className="md:hidden space-y-3">
          {filtered.map((s) => {
            const days = daysUntil(s.subscriptionExpiresAt);
            const expired = days !== null && days < 0;
            const active = s.status === 'active' && !expired;
            const v = s.backupConfig?.visibility || {};
            const extraVis = [v.mysqlSync, v.jsonExport, v.jsonImport, v.googleDrive].filter(Boolean).length;
            return (
              <div
                key={s.id}
                className="rounded-2xl border border-[#ECECEF] bg-white p-4 shadow-xs space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.id)}
                      onChange={() => toggleSelectStore(s.id)}
                      className="h-4 w-4 rounded text-[#877FC1] shrink-0"
                    />
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EDE9FA] text-[#222026]">
                      <Building2 className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-[#222026] truncate">{s.storeName}</div>
                      <div className="font-mono text-[11px] font-bold text-[#877FC1]">
                        Code: {s.storeCode}
                      </div>
                    </div>
                  </div>
                  {active ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" /> ACTIVE
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold text-rose-800">
                      <ShieldAlert className="h-3 w-3" />{' '}
                      {s.status === 'suspended' ? 'SUSPENDED' : 'EXPIRED'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F8F8FC] p-2.5 text-[11px]">
                  <div>
                    <div className="text-[#8E8D94]">Admin Login</div>
                    <div className="font-bold text-[#222026] truncate">{s.adminUser?.name || '—'}</div>
                  </div>
                  <div>
                    <div className="text-[#8E8D94]">Plan / Expiry</div>
                    <div className="font-bold text-[#222026]">
                      {s.planName} • {expired ? `Exp ${Math.abs(days)}d` : `${days}d left`}
                    </div>
                  </div>
                  <div className="col-span-2 text-[10px] text-[#6F6D78]">
                    Backup Tab: {extraVis === 0 ? 'Daily Local Only' : `Daily Local + ${extraVis} extra`}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => openBackupConfigModal(s)}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-2.5 py-2 font-bold text-white"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#DBD3F5]" /> Backup & Sync
                  </button>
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
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#EDE9FA] px-2.5 py-2 font-bold text-[#222026]"
                  >
                    <Calendar className="h-3.5 w-3.5" /> Manage Plan
                  </button>
                  <button
                    onClick={() => {
                      setResetStore(s);
                      setResetPass('');
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#DCDCE2] bg-white px-2.5 py-2 font-semibold text-[#222026]"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-[#877FC1]" /> Password
                  </button>
                  <button
                    onClick={() => {
                      setResetDataTarget(s);
                      setResetDataForm({
                        resetReports: true,
                        stockMode: 'none',
                        resetPurchasesKhata: false,
                      });
                      setResetConfirmCode('');
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 font-bold text-amber-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset Data
                  </button>
                  <button
                    onClick={() => {
                      setDeleteTarget(s);
                      setDeleteConfirmCode('');
                    }}
                    className="col-span-2 inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 font-bold text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete Store Permanently
                  </button>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="rounded-2xl border border-[#ECECEF] bg-white px-4 py-12 text-center text-xs text-[#8E8D94]">
              No stores found. Click <b>Add New Store</b> to onboard your first client.
            </div>
          )}
        </div>

        {/* Tablet / Desktop Stores Table (>= md) */}
        <div className="hidden md:block overflow-hidden rounded-[24px] border border-[#ECECEF] bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#ECECEF] bg-[#F8F8FC] text-[11px] font-bold uppercase text-[#8E8D94]">
                <tr>
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllStores}
                      className="h-4 w-4 rounded text-[#877FC1]"
                    />
                  </th>
                  <th className="px-4 py-3">Store</th>
                  <th className="px-4 py-3">Single Admin</th>
                  <th className="px-4 py-3">Plan & Backup Options</th>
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
                      <td className="px-3 py-3.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(s.id)}
                          onChange={() => toggleSelectStore(s.id)}
                          className="h-4 w-4 rounded text-[#877FC1]"
                        />
                      </td>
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
                      <td className="px-4 py-3.5">
                        <div className="font-semibold">{s.planName}</div>
                        <div className="text-[10px] text-[#8E8D94] mt-0.5">
                          Visible:{' '}
                          {(() => {
                            const v = s.backupConfig?.visibility || {};
                            const count = [v.mysqlSync, v.jsonExport, v.jsonImport, v.googleDrive].filter(Boolean).length;
                            return count === 0 ? 'Daily Local Only' : `Daily Local + ${count} extra`;
                          })()}
                        </div>
                      </td>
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
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            onClick={() => openBackupConfigModal(s)}
                            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-2.5 py-1.5 font-bold text-white hover:bg-slate-800"
                            title="Configure & Show/Hide Store Backup/Sync Options"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 text-[#DBD3F5]" /> Backup & Sync
                          </button>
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
                            <Calendar className="h-3.5 w-3.5" /> Plan
                          </button>
                          <button
                            onClick={() => {
                              setResetStore(s);
                              setResetPass('');
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-[#DCDCE2] bg-white px-2.5 py-1.5 font-semibold text-[#222026] hover:bg-slate-50"
                          >
                            <KeyRound className="h-3.5 w-3.5 text-[#877FC1]" /> Password
                          </button>
                          <button
                            onClick={() => {
                              setResetDataTarget(s);
                              setResetDataForm({
                                resetReports: true,
                                stockMode: 'none',
                                resetPurchasesKhata: false,
                              });
                              setResetConfirmCode('');
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-bold text-amber-800 hover:bg-amber-100"
                            title="Selective Reset: Stock / Reports (Keeps Username & Password)"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Reset Data
                          </button>
                          <button
                            onClick={() => {
                              setDeleteTarget(s);
                              setDeleteConfirmCode('');
                            }}
                            className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                            title="Delete Store & All Data"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-[#8E8D94]">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Store Code * (Unique)</label>
                <input
                  type="text"
                  required
                  value={createForm.storeCode}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, storeCode: e.target.value.toUpperCase() }))
                  }
                  placeholder="e.g., STORE01"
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

      {/* Per-Store Backup & Sync Options + Show/Hide Controls */}
      {configStore && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveBackupConfig}
            className="animate-modal-pop max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#ECECEF] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#222026]">
                  Backup & Sync Options — {configStore.storeName}
                </h3>
                <p className="text-[11px] text-[#8E8D94]">
                  Store Code: <b className="font-mono text-[#877FC1]">{configStore.storeCode}</b> • Configure per-store sync/cloud backup settings & choose which options appear in this store&apos;s Backup &amp; Sync Center.
                </p>
              </div>
              <button type="button" onClick={() => setConfigStore(null)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>

            {/* Show / Hide Toggles for Store UI */}
            <div className="rounded-2xl border border-[#DBD3F5] bg-[#F4F2FC]/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-bold text-[#222026] flex items-center gap-1.5">
                  <Eye className="h-4 w-4 text-[#877FC1]" />
                  <span>Show / Hide Options in Store&apos;s Backup &amp; Sync Center</span>
                </div>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                  Daily Auto Local Download = Always Shown
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[
                  {
                    key: 'mysqlSync',
                    title: 'Hostinger MySQL Cloud Sync',
                    desc: 'Show/hide DB URL, Test DB, Push & Pull buttons in store UI',
                  },
                  {
                    key: 'jsonExport',
                    title: '1. Full JSON Export (Manual Backup)',
                    desc: 'Show/hide manual full .json backup download button',
                  },
                  {
                    key: 'jsonImport',
                    title: '2. Full JSON Import / Restore',
                    desc: 'Show/hide Replace/Merge JSON restore tool in store UI',
                  },
                  {
                    key: 'googleDrive',
                    title: '4. Google Drive Cloud Backup',
                    desc: 'Show/hide Google Drive OAuth setup & cloud restore card',
                  },
                ].map((opt) => {
                  const shown = Boolean(backupForm.visibility?.[opt.key]);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        setBackupForm((f) => ({
                          ...f,
                          visibility: { ...f.visibility, [opt.key]: !shown },
                        }))
                      }
                      className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition ${
                        shown
                          ? 'border-emerald-300 bg-emerald-50/70'
                          : 'border-[#DCDCE2] bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-[#222026]">{opt.title}</div>
                        <div className="text-[10px] text-[#6F6D78] mt-0.5">{opt.desc}</div>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          shown
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {shown ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                        {shown ? 'SHOWN' : 'HIDDEN'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Per-Store MySQL Sync Config */}
            <div className="rounded-2xl border border-[#ECECEF] p-4 space-y-3">
              <div className="flex items-center gap-1.5 font-bold text-[#222026]">
                <Database className="h-4 w-4 text-indigo-600" />
                <span>MySQL Cloud Sync Settings (Per Store)</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-center">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-[#F5F6FA] px-3 py-2.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={Boolean(backupForm.mysqlAutoSync)}
                    onChange={(e) =>
                      setBackupForm((f) => ({ ...f, mysqlAutoSync: e.target.checked }))
                    }
                    className="h-4 w-4 rounded text-indigo-600"
                  />
                  <span>Auto Delta-Sync every change to MySQL</span>
                </label>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#6F6D78]">
                    Custom API Base URL (Optional)
                  </label>
                  <input
                    type="text"
                    value={backupForm.mysqlApiBaseUrl}
                    onChange={(e) =>
                      setBackupForm((f) => ({ ...f, mysqlApiBaseUrl: e.target.value }))
                    }
                    placeholder="Default: current site /api"
                    className="w-full rounded-xl border border-[#DCDCE2] px-3 py-1.5 font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Per-Store Google Drive Cloud Backup Config */}
            <div className="rounded-2xl border border-[#ECECEF] p-4 space-y-3">
              <div className="flex items-center gap-1.5 font-bold text-[#222026]">
                <Cloud className="h-4 w-4 text-sky-600" />
                <span>Google Drive Cloud Backup Settings (Per Store)</span>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#6F6D78]">
                  Google OAuth 2.0 Client ID for this store
                </label>
                <input
                  type="text"
                  value={backupForm.googleClientId}
                  onChange={(e) =>
                    setBackupForm((f) => ({ ...f, googleClientId: e.target.value }))
                  }
                  placeholder="1234567890-abcdefg.apps.googleusercontent.com"
                  className="w-full rounded-xl border border-[#DCDCE2] px-3 py-2 font-mono"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-center">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-[#F5F6FA] px-3 py-2.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={Boolean(backupForm.googleDriveAutoBackupEnabled)}
                    onChange={(e) =>
                      setBackupForm((f) => ({
                        ...f,
                        googleDriveAutoBackupEnabled: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded text-sky-600"
                  />
                  <span>Daily Auto-Backup to Drive (24h)</span>
                </label>
                <div className="flex items-center justify-between rounded-xl bg-[#F5F6FA] px-3 py-2">
                  <span className="font-semibold text-[#6F6D78]">Auto-Prune (Keep Latest):</span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={backupForm.googleDriveAutoPruneCount}
                    onChange={(e) =>
                      setBackupForm((f) => ({
                        ...f,
                        googleDriveAutoPruneCount: Math.max(1, Number(e.target.value || 15)),
                      }))
                    }
                    className="w-16 rounded-lg border border-[#DCDCE2] bg-white px-2 py-1 text-center font-bold"
                  />
                </div>
              </div>
            </div>

            {/* Per-Store Daily Local Download Defaults */}
            <div className="rounded-2xl border border-[#ECECEF] p-4 space-y-2">
              <div className="font-bold text-[#222026]">
                Daily Automatic Local Download Default (Store Settings)
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-center">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-[#F5F6FA] px-3 py-2.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={Boolean(backupForm.dailyLocalBackupEnabled)}
                    onChange={(e) =>
                      setBackupForm((f) => ({ ...f, dailyLocalBackupEnabled: e.target.checked }))
                    }
                    className="h-4 w-4 rounded text-amber-600"
                  />
                  <span>Enable Daily Auto-Download</span>
                </label>
                <div className="flex items-center justify-between rounded-xl bg-[#F5F6FA] px-3 py-2">
                  <span className="font-semibold text-[#6F6D78]">Preferred Daily Time:</span>
                  <input
                    type="time"
                    value={backupForm.dailyLocalBackupTime || '21:00'}
                    onChange={(e) =>
                      setBackupForm((f) => ({ ...f, dailyLocalBackupTime: e.target.value }))
                    }
                    className="rounded-lg border border-[#DCDCE2] bg-white px-2.5 py-1 font-semibold"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfigStore(null)}
                className="rounded-xl border border-[#DCDCE2] px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingConfig}
                className="rounded-xl bg-[#222026] px-5 py-2 font-bold text-white hover:bg-[#35323C] disabled:opacity-50"
              >
                {savingConfig ? 'Saving...' : 'Save Store Options'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Store & All Data Modal */}
      {deleteTarget && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleDeleteStore}
            className="animate-modal-pop w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-rose-700">Delete Store Permanently</h3>
              <button type="button" onClick={() => setDeleteTarget(null)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>
            <p className="text-[#6F6D78] leading-relaxed">
              This will permanently delete <b>{deleteTarget.storeName}</b> (
              <span className="font-mono font-bold text-rose-700">{deleteTarget.storeCode}</span>)
              and all its MySQL products, invoices, customers, suppliers, and login account. Type{' '}
              <b>{deleteTarget.storeCode}</b> below to confirm:
            </p>
            <input
              type="text"
              required
              autoFocus
              value={deleteConfirmCode}
              onChange={(e) => setDeleteConfirmCode(e.target.value.toUpperCase())}
              placeholder={`Type ${deleteTarget.storeCode}`}
              className="w-full rounded-xl border border-rose-300 px-3 py-2.5 text-center font-mono text-sm font-bold uppercase focus:border-rose-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-[#DCDCE2] px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deletingStore}
                className="rounded-xl bg-rose-600 px-5 py-2 font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingStore ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Selective Store Data Reset Modal (Preserves Store, Plan, Username & Password) */}
      {resetDataTarget && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleResetStoreData}
            className="animate-modal-pop max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-amber-800">
                  Reset Store Data — {resetDataTarget.storeName}
                </h3>
                <p className="text-[11px] text-[#6F6D78]">
                  Code: <b className="font-mono">{resetDataTarget.storeCode}</b> • Username:{' '}
                  <b>{resetDataTarget.adminUser?.name || 'Admin'}</b>
                </p>
              </div>
              <button type="button" onClick={() => setResetDataTarget(null)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
              <b>Login &amp; Subscription Preserved:</b> Store Code, Subscription Plan, Admin
              Username, and Password will remain 100% untouched. Only the data sections you tick
              below will be reset across MySQL &amp; synced browsers.
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setResetDataForm({
                    resetReports: true,
                    stockMode: 'none',
                    resetPurchasesKhata: false,
                  })
                }
                className="rounded-xl bg-[#EDE9FA] px-3 py-1.5 font-bold text-[#222026] hover:bg-[#DBD3F5]"
              >
                Reports Only
              </button>
              <button
                type="button"
                onClick={() =>
                  setResetDataForm({
                    resetReports: false,
                    stockMode: 'zero_qty',
                    resetPurchasesKhata: false,
                  })
                }
                className="rounded-xl bg-[#EDE9FA] px-3 py-1.5 font-bold text-[#222026] hover:bg-[#DBD3F5]"
              >
                Zero Stock Qty Only
              </button>
              <button
                type="button"
                onClick={() =>
                  setResetDataForm({
                    resetReports: false,
                    stockMode: 'delete_all',
                    resetPurchasesKhata: false,
                  })
                }
                className="rounded-xl bg-[#EDE9FA] px-3 py-1.5 font-bold text-[#222026] hover:bg-[#DBD3F5]"
              >
                Stock + Catalog Only
              </button>
              <button
                type="button"
                onClick={() =>
                  setResetDataForm({
                    resetReports: true,
                    stockMode: 'delete_all',
                    resetPurchasesKhata: true,
                  })
                }
                className="rounded-xl bg-amber-100 px-3 py-1.5 font-bold text-amber-900 hover:bg-amber-200"
              >
                Full Store Reset (Except Login)
              </button>
            </div>

            {/* Checkboxes & Options */}
            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#ECECEF] p-3.5 hover:bg-[#F8F8FC]">
                <input
                  type="checkbox"
                  checked={resetDataForm.resetReports}
                  onChange={(e) =>
                    setResetDataForm((f) => ({ ...f, resetReports: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 rounded text-amber-600"
                />
                <div>
                  <div className="font-bold text-[#222026]">
                    Reset Sales, Invoices &amp; Reports
                  </div>
                  <div className="text-[11px] text-[#6F6D78]">
                    Clears all sales bills, returns, held carts, EOD cash drawer logs, and Sales /
                    Profit / GST reports.
                  </div>
                </div>
              </label>

              <div className="rounded-2xl border border-[#ECECEF] p-3.5 space-y-2">
                <div className="font-bold text-[#222026]">Stock &amp; Catalog Reset Option</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    { id: 'none', label: 'Keep Stock Untouched' },
                    { id: 'zero_qty', label: 'Set Stock Qty = 0 (Keep Items)' },
                    { id: 'delete_all', label: 'Delete All Stock & Catalog' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setResetDataForm((f) => ({ ...f, stockMode: opt.id }))}
                      className={`rounded-xl border px-3 py-2 text-left text-[11px] font-bold transition ${
                        resetDataForm.stockMode === opt.id
                          ? 'border-amber-500 bg-amber-50 text-amber-900'
                          : 'border-[#DCDCE2] bg-white text-[#6F6D78]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#ECECEF] p-3.5 hover:bg-[#F8F8FC]">
                <input
                  type="checkbox"
                  checked={resetDataForm.resetPurchasesKhata}
                  onChange={(e) =>
                    setResetDataForm((f) => ({ ...f, resetPurchasesKhata: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 rounded text-amber-600"
                />
                <div>
                  <div className="font-bold text-[#222026]">
                    Reset Purchases, Customers &amp; Suppliers Khata
                  </div>
                  <div className="text-[11px] text-[#6F6D78]">
                    Clears purchase orders, customer list, supplier list, and Khata credit ledgers.
                  </div>
                </div>
              </label>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-[#6F6D78]">
                Type <b className="text-[#222026]">{resetDataTarget.storeCode}</b> to confirm reset:
              </label>
              <input
                type="text"
                required
                value={resetConfirmCode}
                onChange={(e) => setResetConfirmCode(e.target.value.toUpperCase())}
                placeholder={`Type ${resetDataTarget.storeCode}`}
                className="w-full rounded-xl border border-amber-300 px-3 py-2.5 text-center font-mono text-sm font-bold uppercase focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetDataTarget(null)}
                className="rounded-xl border border-[#DCDCE2] px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resettingData}
                className="rounded-xl bg-amber-600 px-5 py-2 font-bold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {resettingData ? 'Resetting...' : 'Reset Selected Data'}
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
