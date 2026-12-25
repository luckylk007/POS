import React, { useEffect, useState } from 'react';
import {
  Lock,
  LogIn,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  Eye,
  EyeOff,
  User,
  Building2,
  HelpCircle,
  X,
  Shield,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { loginStoreWithServer, superAdminLogin } from '../../services/mysqlSyncService';
import { verifyLocalPassword } from '../../utils/passwordHash';

export default function LoginScreen() {
  const { users, settings, isOnline, loginUser, loginSuperAdmin, subscriptionError } = useApp();
  const activeUsers = users.filter((u) => u.isActive);

  const [mode, setMode] = useState('store'); // 'store' | 'super'
  const [storeCode, setStoreCode] = useState(
    () => localStorage.getItem('omnipos_last_store_code') || 'LC001'
  );
  const [username, setUsername] = useState(activeUsers[0]?.name || 'LC digital solutions');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(subscriptionError || '');
  const [forgotOpen, setForgotOpen] = useState(false);

  useEffect(() => {
    if (mode === 'store' && activeUsers.length > 0 && !username) {
      setUsername(activeUsers[0].name);
    }
  }, [mode, activeUsers, username]);

  useEffect(() => {
    if (subscriptionError) setError(subscriptionError);
  }, [subscriptionError]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (mode === 'super') {
        const res = await superAdminLogin({
          username: username.trim(),
          password,
          apiBaseUrl: settings.mysqlApiBaseUrl,
        });
        loginSuperAdmin(res.superAdmin);
        return;
      }

      const cleanName = username.trim();
      const cleanPass = password.trim();

      const remote = await loginStoreWithServer({
        storeCode: storeCode.trim(),
        name: cleanName,
        password: cleanPass,
        apiBaseUrl: settings.mysqlApiBaseUrl,
      });

      if (remote?.ok && remote.user) {
        loginUser(remote.user, remote.store);
        return;
      }

      // Offline / local fallback
      const matched = activeUsers.find(
        (u) => u.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (!matched) {
        setError(`User "${cleanName}" not found locally.`);
        return;
      }
      const valid = await verifyLocalPassword(matched, cleanPass);
      if (!valid) {
        setError(`Incorrect password for ${matched.name}.`);
        setPassword('');
        return;
      }
      loginUser(matched, null);
    } catch (err) {
      setError(err.message || 'Login failed.');
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F6FA] p-4">
      <div className="animate-modal-pop w-full max-w-md overflow-hidden rounded-[28px] border border-[#ECECEF] bg-white shadow-xl shadow-slate-900/5">
        {/* Top Charcoal Header */}
        <div className="bg-[#222026] px-6 py-5 text-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10">
                <Sparkles className="h-5 w-5 text-[#DBD3F5]" />
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-tight">
                  {mode === 'super' ? 'Platform Super Admin' : settings.storeName}
                </h1>
                <p className="text-xs text-[#A09EAB]">
                  {mode === 'super'
                    ? 'Manage store subscriptions & password resets'
                    : 'Sign in to your store account'}
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                isOnline
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>

          {/* Store vs Super Admin Toggle */}
          <div className="mt-4 grid grid-cols-2 rounded-2xl bg-white/10 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('store');
                setUsername(activeUsers[0]?.name || 'LC digital solutions');
                setPassword('');
                setError('');
              }}
              className={`rounded-xl py-1.5 transition ${
                mode === 'store' ? 'bg-white text-[#222026]' : 'text-white/75 hover:text-white'
              }`}
            >
              Store Login
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('super');
                setUsername('superadmin');
                setPassword('');
                setError('');
              }}
              className={`inline-flex items-center justify-center gap-1 rounded-xl py-1.5 transition ${
                mode === 'super' ? 'bg-white text-[#222026]' : 'text-white/75 hover:text-white'
              }`}
            >
              <Shield className="h-3.5 w-3.5" /> Super Admin
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {mode === 'store' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#8E8D94]">
                  Store Code
                </label>
                <div className="relative">
                  <Building2 className="absolute left-3.5 top-3 h-4 w-4 text-[#8E8D94]" />
                  <input
                    type="text"
                    required
                    value={storeCode}
                    onChange={(e) => {
                      setStoreCode(e.target.value.toUpperCase());
                      setError('');
                    }}
                    placeholder="e.g., LC001"
                    className="w-full rounded-2xl border border-[#DCDCE2] py-2.5 pl-10 pr-4 text-sm font-mono font-bold uppercase text-[#222026] focus:border-[#877FC1] focus:outline-none"
                  />
                </div>
              </div>

              {activeUsers.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#8E8D94]">
                    Quick Select User
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {activeUsers.map((u) => {
                      const isSelected = u.name.toLowerCase() === username.trim().toLowerCase();
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setUsername(u.name);
                            setError('');
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            isSelected
                              ? 'border-[#877FC1] bg-[#F4F2FC] text-[#222026]'
                              : 'border-[#ECECEF] bg-white text-[#6F6D78] hover:bg-[#F5F6FA]'
                          }`}
                        >
                          {isSelected && <ShieldCheck className="h-3.5 w-3.5 text-[#877FC1]" />}
                          <span>{u.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#8E8D94]">
              {mode === 'super' ? 'Super Admin Username' : 'Username'}
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-3 h-4 w-4 text-[#8E8D94]" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setError('');
                }}
                placeholder="Enter username"
                className="w-full rounded-2xl border border-[#DCDCE2] py-2.5 pl-10 pr-4 text-sm font-bold text-[#222026] focus:border-[#877FC1] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#8E8D94]">
                Password
              </label>
              {mode === 'store' && (
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#877FC1] hover:underline"
                >
                  <HelpCircle className="h-3 w-3" /> Forgot Password?
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="absolute left-3.5 top-3 h-4 w-4 text-[#8E8D94]" />
              <input
                type={showPass ? 'text' : 'password'}
                required
                autoFocus
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                placeholder="Enter password"
                className="w-full rounded-2xl border border-[#DCDCE2] py-2.5 pl-10 pr-10 text-center text-base font-bold tracking-wider text-[#222026] focus:border-[#877FC1] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-2.5 rounded-lg p-1 text-[#8E8D94] hover:text-[#222026]"
                title={showPass ? 'Hide password' : 'Show password'}
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#222026] py-3 text-sm font-bold text-white shadow-sm hover:bg-[#35323C] transition disabled:opacity-50"
          >
            <LogIn className="h-4 w-4 text-[#DBD3F5]" />
            {submitting ? 'Verifying & Syncing...' : mode === 'super' ? 'Open Super Admin' : 'Login'}
          </button>
        </form>
      </div>

      {forgotOpen && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <div className="animate-modal-pop w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-3 text-xs text-[#6F6D78]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#222026]">Password Reset Options</h3>
              <button onClick={() => setForgotOpen(false)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>
            <p>
              <b>Cashiers / Staff:</b> Ask your Store Owner (Admin) to open{' '}
              <b>Settings & Sync → Roles & Security</b> and click <b>Reset Password</b> for your
              account.
            </p>
            <p>
              <b>Store Owner (Admin):</b> Contact your Platform Provider / Super Admin to reset your
              Store Owner password from the <b>Super Admin Console</b>.
            </p>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setForgotOpen(false)}
                className="rounded-xl bg-[#222026] px-4 py-2 font-bold text-white"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
