import React, { useEffect, useState } from 'react';
import {
  Store,
  Users,
  Database,
  Plus,
  Trash2,
  Shield,
  AlertTriangle,
  KeyRound,
  Lock,
  X,
} from 'lucide-react';
import {
  clearAllDatabaseData,
  db,
  generateId,
  getOrCreateTerminalCode,
  saveSettingsBulk,
  setTerminalCode,
} from '../../db/db';
import { useApp } from '../../context/AppContext';
import {
  changeOwnPassword,
  createStaffAccount,
  resetStaffPassword,
} from '../../services/mysqlSyncService';
import { verifyLocalPassword } from '../../utils/passwordHash';
import BackupSyncCenter from './BackupSyncCenter';
import PinOverrideModal from '../common/PinOverrideModal';

export default function SettingsView() {
  const { settings, users, activeUser, isAdmin, setActiveUser, addToast } = useApp();
  const [tab, setTab] = useState('backup'); // 'backup' | 'store' | 'rbac'

  const [storeForm, setStoreForm] = useState({ ...settings });
  const [terminalCodeInput, setTerminalCodeInput] = useState(() => getOrCreateTerminalCode());

  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState('cashier');
  const [newUserPin, setNewUserPin] = useState('');
  const [resetPinOpen, setResetPinOpen] = useState(false);

  // Self password change
  const [myPassForm, setMyPassForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [changingMyPass, setChangingMyPass] = useState(false);

  // Admin reset staff password modal
  const [resetStaffTarget, setResetStaffTarget] = useState(null);
  const [resetStaffNewPass, setResetStaffNewPass] = useState('');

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

  const handleAddUser = async (e) => {
    e.preventDefault();
    if (!newUserName.trim() || newUserPin.trim().length < 4) {
      addToast('Enter a user name and password (4+ characters).', 'error');
      return;
    }
    try {
      await createStaffAccount({
        id: generateId('usr'),
        name: newUserName.trim(),
        role: newUserRole,
        password: newUserPin.trim(),
      });
      setNewUserName('');
      setNewUserPin('');
      addToast('Staff account created securely.', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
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

  const handleAdminResetStaff = async (e) => {
    e.preventDefault();
    if (!resetStaffTarget || resetStaffNewPass.trim().length < 4) {
      addToast('Password must be at least 4 characters.', 'error');
      return;
    }
    try {
      await resetStaffPassword({
        targetUserId: resetStaffTarget.id,
        newPassword: resetStaffNewPass.trim(),
      });
      addToast(`Password reset for ${resetStaffTarget.name}.`, 'success');
      setResetStaffTarget(null);
      setResetStaffNewPass('');
    } catch (err) {
      addToast(err.message, 'error');
    }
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
          <Users className="h-4 w-4" /> Passwords, Roles & Security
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
                Cashier Max Discount % (Without Admin Approval)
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

      {tab === 'rbac' && (
        <div className="space-y-5 max-w-3xl">
          {/* Self-Service Password Change (Available to ALL users) */}
          <form
            onSubmit={handleChangeOwnPassword}
            className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-indigo-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">Change My Password</h3>
                <p className="text-xs text-slate-500">
                  Signed in as <b>{activeUser?.name}</b>. Passwords are stored securely hashed (bcrypt).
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

          {/* Store Staff Management */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-indigo-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Role-Based Access Control (RBAC)
                </h3>
                <p className="text-xs text-slate-500">
                  Cashiers cannot view cost prices, delete stock, void bills, or exceed discount limits without Admin approval.
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {users.map((u) => (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div>
                    <div className="font-bold text-slate-900">{u.name}</div>
                    <div className="text-xs text-slate-500 uppercase">
                      Role: <b>{u.role}</b> • Password Protected (Hashed)
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setResetStaffTarget(u);
                          setResetStaffNewPass('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-indigo-600" /> Reset Password
                      </button>
                      {users.length > 1 && u.id !== activeUser?.id && (
                        <button
                          onClick={() => db.users.delete(u.id)}
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                          title="Delete User"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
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
                  placeholder="Staff Username"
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
                  minLength={4}
                  value={newUserPin}
                  onChange={(e) => setNewUserPin(e.target.value)}
                  placeholder="Password (4+ chars)"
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
                Switch to an Admin account to add staff or reset staff passwords.
              </p>
            )}

            {isAdmin && (
              <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-rose-900">
                      Clear Local Browser Cache / Factory Reset
                    </div>
                    <div className="text-[11px] text-rose-700">
                      Clears local IndexedDB on this browser only (Hostinger MySQL store data remains safe unless deleted in MySQL).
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
            )}
          </div>
        </div>
      )}

      {/* Admin Reset Staff Password Modal */}
      {resetStaffTarget && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAdminResetStaff}
            className="animate-modal-pop w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Reset Password — {resetStaffTarget.name}
              </h3>
              <button type="button" onClick={() => setResetStaffTarget(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <input
              type="password"
              required
              minLength={4}
              autoFocus
              value={resetStaffNewPass}
              onChange={(e) => setResetStaffNewPass(e.target.value)}
              placeholder="New Password (4+ chars)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetStaffTarget(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 font-bold text-white"
              >
                Save Password
              </button>
            </div>
          </form>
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
          setActiveUser(null);
          addToast('Local browser data cleared.', 'info');
        }}
      />
    </div>
  );
}
