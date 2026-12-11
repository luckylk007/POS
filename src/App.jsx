import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ShoppingBag,
  Package,
  BookOpen,
  Truck,
  Calculator,
  BarChart3,
  Settings,
  Wifi,
  WifiOff,
  UserCircle2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { db } from './db/db';
import { AppProvider, useApp } from './context/AppContext';
import ToastContainer from './components/common/ToastContainer';
import FirstTimeSetup from './components/common/FirstTimeSetup';
import PosBillingView from './components/pos/PosBillingView';
import InventoryView from './components/catalog/InventoryView';
import KhataLedgerView from './components/khata/KhataLedgerView';
import PurchasesView from './components/purchases/PurchasesView';
import EodRegisterView from './components/eod/EodRegisterView';
import ReportsView from './components/reports/ReportsView';
import SettingsView from './components/settings/SettingsView';

function MainShell() {
  const {
    ready,
    settings,
    users,
    activeUser,
    setActiveUser,
    switchUser,
    isOnline,
    activeTab,
    setActiveTab,
    addToast,
  } = useApp();

  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [targetUser, setTargetUser] = useState(null);
  const [pinInput, setPinInput] = useState('');

  const variants = useLiveQuery(() => db.variants.toArray(), [], []);
  const products = useLiveQuery(() => db.products.toArray(), [], []);

  const lowStockCount = useMemo(() => {
    const pMap = new Map(products.map((p) => [p.id, p]));
    return variants.filter((v) => {
      const p = pMap.get(v.productId);
      const th = Number(v.minStockThreshold ?? p?.minStockThreshold ?? 5);
      return Number(v.stock) <= th;
    }).length;
  }, [variants, products]);

  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-white">
        <div className="text-center space-y-2">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
          <p className="text-sm font-medium text-slate-300">Loading OmniPOS Offline Database...</p>
        </div>
      </div>
    );
  }

  if (users.length === 0) {
    return (
      <>
        <FirstTimeSetup
          onComplete={(adminUser) => {
            if (adminUser) setActiveUser(adminUser);
          }}
        />
        <ToastContainer />
      </>
    );
  }

  const navItems = [
    { id: 'pos', label: 'POS Billing', icon: ShoppingBag },
    { id: 'inventory', label: 'Catalog & Stock', icon: Package, badge: lowStockCount },
    { id: 'khata', label: 'Khata & CRM', icon: BookOpen },
    { id: 'purchases', label: 'Purchases / PO', icon: Truck },
    { id: 'eod', label: 'EOD Cash', icon: Calculator },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'settings', label: 'Settings & Sync', icon: Settings },
  ];

  const handleUserPick = (u) => {
    if (u.id === activeUser?.id) {
      setSwitchModalOpen(false);
      return;
    }
    setTargetUser(u);
    setPinInput('');
  };

  const handlePinConfirm = (e) => {
    e.preventDefault();
    if (!targetUser) return;
    if (pinInput.trim() === String(targetUser.pin).trim()) {
      switchUser(targetUser);
      setTargetUser(null);
      setPinInput('');
      setSwitchModalOpen(false);
    } else {
      addToast(`Incorrect PIN for ${targetUser.name}.`, 'error');
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100">
      {/* Top Bar */}
      <header className="no-print flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950 px-4 py-2.5 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 font-extrabold text-sm shadow-sm">
            OP
          </div>
          <div className="hidden sm:block">
            <div className="text-sm font-bold leading-tight">{settings.storeName}</div>
            <div className="text-[10px] text-slate-400">Category-Agnostic Offline POS PWA</div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto px-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden md:inline">{item.label}</span>
                {item.badge > 0 && (
                  <span className="ml-0.5 rounded-full bg-amber-400 px-1.5 py-0.2 text-[10px] font-extrabold text-slate-950">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Status & User Switcher */}
        <div className="flex items-center gap-2">
          <span
            className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              isOnline
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-amber-500/20 text-amber-300'
            }`}
            title={isOnline ? 'Online (Cloud Sync Ready)' : 'Offline Mode (Local IndexedDB Active)'}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {isOnline ? 'Online' : 'Offline'}
          </span>

          <button
            onClick={() => {
              setTargetUser(null);
              setSwitchModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
          >
            <UserCircle2 className="h-4 w-4 text-indigo-400" />
            <span className="max-w-[110px] truncate">{activeUser?.name || 'Operator'}</span>
            <span className="rounded bg-indigo-500/30 px-1.5 py-0.5 text-[10px] uppercase text-indigo-200">
              {activeUser?.role}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="no-print flex-1 overflow-hidden p-3 sm:p-4">
        {activeTab === 'pos' && <PosBillingView />}
        {activeTab === 'inventory' && <InventoryView />}
        {activeTab === 'khata' && <KhataLedgerView />}
        {activeTab === 'purchases' && <PurchasesView />}
        {activeTab === 'eod' && <EodRegisterView />}
        {activeTab === 'reports' && <ReportsView />}
        {activeTab === 'settings' && <SettingsView />}
      </main>

      <ToastContainer />

      {/* Switch Operator / PIN Modal */}
      {switchModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <ShieldCheck className="h-5 w-5 text-indigo-600" />
                <span>Switch Staff Operator</span>
              </div>
              <button onClick={() => setSwitchModalOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            {!targetUser ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">
                  Select an operator profile and enter their security PIN to switch.
                </p>
                {users.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => handleUserPick(u)}
                    className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm transition ${
                      u.id === activeUser?.id
                        ? 'border-indigo-500 bg-indigo-50 font-bold text-indigo-900'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span>{u.name}</span>
                    <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      {u.role}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <form onSubmit={handlePinConfirm} className="space-y-3">
                <div className="text-xs text-slate-600">
                  Enter PIN for <b>{targetUser.name}</b> ({targetUser.role.toUpperCase()}):
                </div>
                <input
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Enter PIN"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-center text-lg tracking-widest"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setTargetUser(null)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white"
                  >
                    Unlock
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <MainShell />
    </AppProvider>
  );
}
