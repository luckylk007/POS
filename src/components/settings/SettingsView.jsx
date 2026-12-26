import React, { useEffect, useState } from 'react';
import {
  Store,
  Database,
  Shield,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import {
  clearAllDatabaseData,
  getOrCreateTerminalCode,
  saveSettingsBulk,
  setTerminalCode,
} from '../../db/db';
import { useApp } from '../../context/AppContext';
import { changeOwnPassword } from '../../services/mysqlSyncService';
import { verifyLocalPassword } from '../../utils/passwordHash';
import BackupSyncCenter from './BackupSyncCenter';
import PinOverrideModal from '../common/PinOverrideModal';

export default function SettingsView() {
  const { settings, activeUser, setActiveUser, addToast } = useApp();
  const [tab, setTab] = useState('backup'); // 'backup' | 'store' | 'security'

  const [storeForm, setStoreForm] = useState({ ...settings });
  const [terminalCodeInput, setTerminalCodeInput] = useState(() => getOrCreateTerminalCode());

  const [resetPinOpen, setResetPinOpen] = useState(false);

  // Self password change
  const [myPassForm, setMyPassForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [changingMyPass, setChangingMyPass] = useState(false);

  useEffect(() => {
    setStoreForm({ ...settings });
  }, [settings]);

  const handleSaveStore = async (e) => {
    e.preventDefault();
    const savedTerm = setTerminalCode(terminalCodeInput);
    setTerminalCodeInput(savedTerm);
    await saveSettingsBulk(storeForm);
    addToast(`Store settings saved (Terminal Code: ${savedTerm}).`, 'success');
  };

  const handleChangeOwnPassword = async (e) => {
    e.preventDefault();
    if (myPassForm.newPassword.length < 4) {
      addToast('New password must be at least 4 characters.', 'error');
      return;
    }
    if (myPassForm.newPassword !== myPassForm.confirm) {
      addToast('New password and confirmation do not match.', 'error');
      return;
    }
    setChangingMyPass(true);
    try {
      const localOk = await verifyLocalPassword(activeUser, myPassForm.currentPassword);
      if (!localOk && !navigator.onLine) {
        throw new Error('Current password is incorrect.');
      }
      await changeOwnPassword({
        currentPassword: myPassForm.currentPassword,
        newPassword: myPassForm.newPassword,
        user: activeUser,
      });
      setMyPassForm({ currentPassword: '', newPassword: '', confirm: '' });
      addToast('Your password has been updated.', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setChangingMyPass(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto">
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs shrink-0">
        <button
          onClick={() => setTab('backup')}
          className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'backup' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <Database className="h-4 w-4" /> Backup & Sync Center
        </button>
        <button
          onClick={() => setTab('store')}
          className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'store' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <Store className="h-4 w-4" /> Store & Billing Profile
        </button>
        <button
          onClick={() => setTab('security')}
          className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'security' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <Shield className="h-4 w-4" /> Password & Security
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
            <div>
              <label className="mb-1 block text-xs font-semibold">
                Counter / Terminal Code (Prevents Multi-PC Bill Collisions)
              </label>
              <input
                type="text"
                maxLength={6}
                value={terminalCodeInput}
                onChange={(e) => setTerminalCodeInput(e.target.value.toUpperCase())}
                placeholder="e.g., C1 or T1"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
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

      {tab === 'security' && (
        <div className="space-y-5 max-w-3xl">
          {/* Self-Service Password Change (Single Store Admin) */}
          <form
            onSubmit={handleChangeOwnPassword}
            className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-indigo-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">Change Store Admin Password</h3>
                <p className="text-xs text-slate-500">
                  Signed in as <b>{activeUser?.name}</b> (Single Admin Mode). Passwords are stored securely hashed (bcrypt).
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="password"
                required
                value={myPassForm.currentPassword}
                onChange={(e) => setMyPassForm((f) => ({ ...f, currentPassword: e.target.value }))}
                placeholder="Current Password"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={4}
                value={myPassForm.newPassword}
                onChange={(e) => setMyPassForm((f) => ({ ...f, newPassword: e.target.value }))}
                placeholder="New Password (4+ chars)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={4}
                value={myPassForm.confirm}
                onChange={(e) => setMyPassForm((f) => ({ ...f, confirm: e.target.value }))}
                placeholder="Confirm New Password"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={changingMyPass}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {changingMyPass ? 'Updating...' : 'Update My Password'}
            </button>
          </form>

          {/* Single-Admin Security Policy & Local Device Wipe */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-indigo-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Single-Admin Access Policy
                </h3>
                <p className="text-xs text-slate-500">
                  Each store has one dedicated Admin account (no staff/cashier sub-accounts).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm">
              <div>
                <div className="font-bold text-slate-900">{activeUser?.name}</div>
                <div className="text-xs text-slate-500 uppercase">
                  Role: <b>Store Admin</b> • Password Protected (Hashed)
                </div>
              </div>
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold text-emerald-800">
                Active Owner
              </span>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-rose-900">
                    Clear Local Browser Cache / Factory Reset
                  </div>
                  <div className="text-[11px] text-rose-700">
                    Clears local IndexedDB on this browser only (Hostinger MySQL store data remains safe unless deleted from Super Admin / MySQL).
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetPinOpen(true)}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                Wipe Local Device
              </button>
            </div>
          </div>
        </div>
      )}

      <PinOverrideModal
        isOpen={resetPinOpen}
        title="Confirm Local Device Wipe"
        message="Enter your Admin password to clear local IndexedDB data on this device."
        onCancel={() => setResetPinOpen(false)}
        onSuccess={async () => {
          setResetPinOpen(false);
          localStorage.setItem('omnipos_factory_reset', '1');
          await clearAllDatabaseData();
          localStorage.removeItem('omnipos_active_user_id');
          localStorage.removeItem('omnipos_active_store_id');
          localStorage.removeItem('omnipos_last_store_code');
          localStorage.removeItem('omnipos_store_session');
          setActiveUser(null);
          addToast('Local browser data cleared.', 'info');
        }}
      />
    </div>
  );
}
