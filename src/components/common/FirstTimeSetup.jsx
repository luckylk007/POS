import React, { useState } from 'react';
import { Store, ShieldCheck, Upload, ArrowRight, CheckCircle2, Database, X } from 'lucide-react';
import { DEFAULT_SETTINGS, db, generateId, saveSettingsBulk } from '../../db/db';
import { parseAndValidateBackup, restoreBackup } from '../../services/backupService';
import { loginStoreWithServer } from '../../services/mysqlSyncService';
import { hashLocalVerifier } from '../../utils/passwordHash';
import { useApp } from '../../context/AppContext';

export default function FirstTimeSetup({ onComplete }) {
  const { addToast } = useApp();
  const [storeName, setStoreName] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('₹');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storeGstin, setStoreGstin] = useState('');

  const [adminName, setAdminName] = useState('Owner');
  const [adminPin, setAdminPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [cashierName, setCashierName] = useState('');
  const [cashierPin, setCashierPin] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [mysqlModalOpen, setMysqlModalOpen] = useState(false);
  const [mysqlUrl, setMysqlUrl] = useState(`${window.location.origin}/api`);
  const [mysqlStoreCode, setMysqlStoreCode] = useState('LC001');
  const [mysqlUsername, setMysqlUsername] = useState('');
  const [mysqlPassword, setMysqlPassword] = useState('');

  const handleMysqlPullSetup = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await loginStoreWithServer({
        storeCode: mysqlStoreCode,
        name: mysqlUsername,
        password: mysqlPassword,
        apiBaseUrl: mysqlUrl,
      });
      if (!res?.ok) {
        setError('Could not connect to Hostinger MySQL API. Check URL and credentials.');
        return;
      }
      localStorage.removeItem('omnipos_factory_reset');
      addToast(`Connected to ${res.store.storeName}!`, 'success');
      setMysqlModalOpen(false);
      onComplete(res.user);
    } catch (err) {
      setError(`MySQL login failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSetupSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!storeName.trim()) {
      setError('Please enter your store or business name.');
      return;
    }
    if (!adminName.trim()) {
      setError('Please enter the Admin / Owner name.');
      return;
    }
    if (adminPin.trim().length < 4) {
      setError('Admin PIN must be at least 4 digits.');
      return;
    }
    if (adminPin.trim() !== confirmPin.trim()) {
      setError('Admin PIN and confirmation PIN do not match.');
      return;
    }
    if (cashierName.trim() && cashierPin.trim().length < 4) {
      setError('Cashier PIN must be at least 4 digits (or leave Cashier blank).');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      await saveSettingsBulk({
        ...DEFAULT_SETTINGS,
        storeName: storeName.trim(),
        currencySymbol: currencySymbol.trim() || '₹',
        storePhone: storePhone.trim(),
        storeAddress: storeAddress.trim(),
        storeGstin: storeGstin.trim(),
      });

      const adminId = generateId('usr');
      const adminUser = {
        id: adminId,
        name: adminName.trim(),
        role: 'admin',
        passwordVerifier: await hashLocalVerifier(adminId, adminPin.trim()),
        isActive: true,
        createdAt: now,
      };
      const usersToCreate = [adminUser];

      if (cashierName.trim()) {
        const cashierId = generateId('usr');
        usersToCreate.push({
          id: cashierId,
          name: cashierName.trim(),
          role: 'cashier',
          passwordVerifier: await hashLocalVerifier(cashierId, cashierPin.trim()),
          isActive: true,
          createdAt: now,
        });
      }

      await db.users.bulkPut(usersToCreate);
      localStorage.removeItem('omnipos_factory_reset');
      localStorage.removeItem('omnipos_active_user_id');
      addToast(`${storeName.trim()} setup complete! Please login with your password.`, 'success');
      onComplete(null);
    } catch (err) {
      setError(err.message || 'Failed to initialize store.');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSaving(true);
    try {
      const text = await file.text();
      const parsed = await parseAndValidateBackup(text);
      if (!parsed.valid) {
        setError(parsed.error);
        setSaving(false);
        return;
      }
      await restoreBackup(parsed.payload, 'replace');
      const users = await db.users.toArray();
      const admin = users.find((u) => u.role === 'admin' && u.isActive) || users[0] || null;
      if (admin) {
        localStorage.setItem('omnipos_active_user_id', admin.id);
      }
      addToast(
        `Restored ${parsed.summary.totalRecords} records from ${file.name}!`,
        'success',
        5000
      );
      onComplete(admin);
    } catch (err) {
      setError(`Restore failed: ${err.message}`);
    } finally {
      setSaving(false);
      e.target.value = '';
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4">
      <div className="w-full max-w-2xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-600 text-white font-extrabold">
              OP
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">OmniPOS Store Setup</h1>
              <p className="text-xs text-slate-500">
                Set up your business profile and Owner PIN, or restore an existing backup.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMysqlModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
            >
              <Database className="h-4 w-4 text-indigo-600" /> Connect Hostinger MySQL
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100">
              <Upload className="h-4 w-4 text-emerald-600" /> Restore Backup (.json)
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleRestoreUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSetupSubmit} className="space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-700">
              <Store className="h-4 w-4" /> Business Details
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Store / Shop Name *
                </label>
                <input
                  type="text"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="e.g., Sunrise Mart, Apex Hardware"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  autoFocus
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Currency Symbol
                </label>
                <input
                  type="text"
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  placeholder="₹"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Phone (Optional)
                </label>
                <input
                  type="text"
                  value={storePhone}
                  onChange={(e) => setStorePhone(e.target.value)}
                  placeholder="+91 ..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  GSTIN / Tax ID (Optional)
                </label>
                <input
                  type="text"
                  value={storeGstin}
                  onChange={(e) => setStoreGstin(e.target.value)}
                  placeholder="Tax registration number"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Store Address (Optional)
              </label>
              <input
                type="text"
                value={storeAddress}
                onChange={(e) => setStoreAddress(e.target.value)}
                placeholder="Printed on receipts and invoices"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-800">
              <ShieldCheck className="h-4 w-4 text-indigo-600" /> Owner / Admin Security PIN
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Admin Name *
                </label>
                <input
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Admin PIN (4+ digits) *
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={adminPin}
                  onChange={(e) => setAdminPin(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Confirm Password / PIN *
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-slate-200">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Optional Front-Desk Cashier Name
                </label>
                <input
                  type="text"
                  value={cashierName}
                  onChange={(e) => setCashierName(e.target.value)}
                  placeholder="Leave blank to add later"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Cashier Password / PIN (4+ chars)
                </label>
                <input
                  type="password"
                  value={cashierPin}
                  onChange={(e) => setCashierPin(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>100% local IndexedDB storage • Works offline</span>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Launching...' : 'Launch POS'} <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>

      {mysqlModalOpen && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleMysqlPullSetup}
            className="animate-modal-pop w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <Database className="h-5 w-5 text-indigo-600" />
                <span>Connect Existing Hostinger MySQL Store</span>
              </div>
              <button type="button" onClick={() => setMysqlModalOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Pull your existing products, invoices, Khata, and staff accounts from Hostinger MySQL onto this device.
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold">Hostinger API URL</label>
              <input
                type="text"
                required
                value={mysqlUrl}
                onChange={(e) => setMysqlUrl(e.target.value)}
                placeholder="https://yourdomain.com/api"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Store Code</label>
              <input
                type="text"
                required
                value={mysqlStoreCode}
                onChange={(e) => setMysqlStoreCode(e.target.value.toUpperCase())}
                placeholder="LC001"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Username</label>
              <input
                type="text"
                required
                value={mysqlUsername}
                onChange={(e) => setMysqlUsername(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Password</label>
              <input
                type="password"
                required
                value={mysqlPassword}
                onChange={(e) => setMysqlPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMysqlModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white"
              >
                {saving ? 'Connecting...' : 'Pull Store & Launch'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
