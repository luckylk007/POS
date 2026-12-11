import React, { useEffect, useState } from 'react';
import { Store, Users, Database, Plus, Trash2, Shield, AlertTriangle } from 'lucide-react';
import { clearAllDatabaseData, db, generateId, saveSettingsBulk } from '../../db/db';
import { useApp } from '../../context/AppContext';
import BackupSyncCenter from './BackupSyncCenter';
import PinOverrideModal from '../common/PinOverrideModal';

export default function SettingsView() {
  const { settings, users, isAdmin, setActiveUser, addToast } = useApp();
  const [tab, setTab] = useState('backup'); // 'backup' | 'store' | 'rbac'

  const [storeForm, setStoreForm] = useState({ ...settings });
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState('cashier');
  const [newUserPin, setNewUserPin] = useState('');
  const [resetPinOpen, setResetPinOpen] = useState(false);

  useEffect(() => {
    setStoreForm({ ...settings });
  }, [settings]);

  const handleSaveStore = async (e) => {
    e.preventDefault();
    await saveSettingsBulk(storeForm);
    addToast('Store & billing settings saved.', 'success');
  };

  const handleAddUser = async (e) => {
    e.preventDefault();
    if (!newUserName.trim() || newUserPin.trim().length < 4) {
      addToast('Enter a user name and a 4+ digit PIN.', 'error');
      return;
    }
    await db.users.put({
      id: generateId('usr'),
      name: newUserName.trim(),
      role: newUserRole,
      pin: newUserPin.trim(),
      isActive: true,
      createdAt: new Date().toISOString(),
    });
    setNewUserName('');
    setNewUserPin('');
    addToast('Staff account created.', 'success');
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <button
          onClick={() => setTab('backup')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'backup' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <Database className="h-4 w-4" /> Backup & Sync Center
        </button>
        <button
          onClick={() => setTab('store')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'store' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <Store className="h-4 w-4" /> Store & Billing Profile
        </button>
        <button
          onClick={() => setTab('rbac')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'rbac' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <Users className="h-4 w-4" /> Roles & PIN Security (RBAC)
        </button>
      </div>

      {tab === 'backup' && <BackupSyncCenter />}

      {tab === 'store' && (
        <form
          onSubmit={handleSaveStore}
          className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 max-w-3xl"
        >
          <h3 className="text-base font-bold text-slate-900">Store Profile & Tax Preferences</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Store Name</label>
              <input
                type="text"
                value={storeForm.storeName || ''}
                onChange={(e) => setStoreForm((f) => ({ ...f, storeName: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Phone</label>
              <input
                type="text"
                value={storeForm.storePhone || ''}
                onChange={(e) => setStoreForm((f) => ({ ...f, storePhone: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Store Address</label>
              <input
                type="text"
                value={storeForm.storeAddress || ''}
                onChange={(e) => setStoreForm((f) => ({ ...f, storeAddress: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">GSTIN / Tax ID</label>
              <input
                type="text"
                value={storeForm.storeGstin || ''}
                onChange={(e) => setStoreForm((f) => ({ ...f, storeGstin: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Currency Symbol</label>
              <input
                type="text"
                value={storeForm.currencySymbol || '₹'}
                onChange={(e) => setStoreForm((f) => ({ ...f, currencySymbol: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                Cashier Max Discount % (Without Admin PIN)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                disabled={!isAdmin}
                value={storeForm.cashierMaxDiscountPercent ?? 10}
                onChange={(e) =>
                  setStoreForm((f) => ({
                    ...f,
                    cashierMaxDiscountPercent: Number(e.target.value),
                  }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Default Print Format</label>
              <select
                value={storeForm.defaultPrintFormat || 'thermal80'}
                onChange={(e) =>
                  setStoreForm((f) => ({ ...f, defaultPrintFormat: e.target.value }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="thermal58">58mm Thermal Receipt</option>
                <option value="thermal80">80mm Thermal Receipt</option>
                <option value="a4">A4 GST Invoice</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"
          >
            Save Store Settings
          </button>
        </form>
      )}

      {tab === 'rbac' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 max-w-3xl">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-indigo-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">Role-Based Access Control (RBAC)</h3>
              <p className="text-xs text-slate-500">
                Cashiers cannot view cost prices, delete stock, or exceed discount limits without
                an Admin PIN override.
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {users.map((u) => (
              <div key={u.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <div className="font-bold text-slate-900">{u.name}</div>
                  <div className="text-xs text-slate-500 uppercase">
                    Role: <b>{u.role}</b> {isAdmin && `• PIN: ${u.pin}`}
                  </div>
                </div>
                {isAdmin && users.length > 1 && (
                  <button
                    onClick={() => db.users.delete(u.id)}
                    className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {isAdmin ? (
            <form onSubmit={handleAddUser} className="grid grid-cols-1 gap-3 sm:grid-cols-4 pt-2">
              <input
                type="text"
                required
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                placeholder="Staff Name"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="cashier">Cashier</option>
                <option value="admin">Admin / Owner</option>
              </select>
              <input
                type="password"
                required
                value={newUserPin}
                onChange={(e) => setNewUserPin(e.target.value)}
                placeholder="4-6 digit PIN"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" /> Add Staff
              </button>
            </form>
          ) : (
            <p className="text-xs font-medium text-amber-700">
              Switch to an Admin account from the top bar to manage staff PINs.
            </p>
          )}

          {isAdmin && (
            <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-rose-900">Factory Reset / Wipe Store Data</div>
                  <div className="text-[11px] text-rose-700">
                    Permanently clears all local IndexedDB data (catalog, sales, customers, ledgers)
                    and returns to initial store setup.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetPinOpen(true)}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                Wipe & Reset Store
              </button>
            </div>
          )}
        </div>
      )}

      <PinOverrideModal
        isOpen={resetPinOpen}
        title="Confirm Factory Reset"
        message="Enter your Admin PIN to permanently wipe all local store data and restart setup."
        onCancel={() => setResetPinOpen(false)}
        onSuccess={async () => {
          setResetPinOpen(false);
          await clearAllDatabaseData();
          localStorage.removeItem('omnipos_active_user_id');
          setActiveUser(null);
          addToast('All local data cleared. Store ready for fresh setup.', 'info');
        }}
      />
    </div>
  );
}
