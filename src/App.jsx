import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  LayoutDashboard,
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
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  Plus,
} from 'lucide-react';
import { db } from './db/db';
import { AppProvider, useApp } from './context/AppContext';
import ToastContainer from './components/common/ToastContainer';
import FirstTimeSetup from './components/common/FirstTimeSetup';
import DashboardView from './components/dashboard/DashboardView';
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

  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('omnipos_sidebar_collapsed') === 'true'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('omnipos_sidebar_collapsed', String(next));
      return next;
    });
  };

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
    {
      id: 'dashboard',
      label: 'Dashboard',
      subtitle: 'Store overview, today’s sales & quick shortcuts',
      icon: LayoutDashboard,
    },
    {
      id: 'pos',
      label: 'POS Billing',
      subtitle: 'Fast checkout · Shortcuts: F2 Search · F4 Hold · F8 Pay',
      icon: ShoppingBag,
    },
    {
      id: 'inventory',
      label: 'Catalog & Stock',
      subtitle: 'Products, variants, UoM, FEFO batches, serials & barcodes',
      icon: Package,
      badge: lowStockCount,
    },
    {
      id: 'khata',
      label: 'Khata & CRM',
      subtitle: 'Customer Udhaar, supplier payables & WhatsApp reminders',
      icon: BookOpen,
    },
    {
      id: 'purchases',
      label: 'Purchases / PO',
      subtitle: 'Receive supplier stock & restock low-stock items',
      icon: Truck,
    },
    {
      id: 'eod',
      label: 'EOD Cash',
      subtitle: 'Daily cash drawer reconciliation & petty expenses',
      icon: Calculator,
    },
    {
      id: 'reports',
      label: 'Reports',
      subtitle: 'Sales, profit margins, dead stock, low stock & GST CSV exports',
      icon: BarChart3,
    },
    {
      id: 'settings',
      label: 'Settings & Sync',
      subtitle: 'Store profile, RBAC PINs, local backups & Google Drive sync',
      icon: Settings,
    },
  ];

  const currentNav = navItems.find((n) => n.id === activeTab) || navItems[0];

  const handleNavClick = (id) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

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

  const renderSidebarContent = (isCollapsed = false, isMobile = false) => (
    <div className="flex h-full flex-col bg-slate-950 text-slate-200 select-none">
      {/* Brand Header */}
      <div
        className={`flex h-14 shrink-0 items-center border-b border-slate-800/80 px-3 ${
          isCollapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        <button
          onClick={() => handleNavClick('dashboard')}
          className="flex items-center gap-2.5 text-left min-w-0"
          title={settings.storeName}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 font-extrabold text-sm text-white shadow-sm">
            OP
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white leading-tight">
                {settings.storeName}
              </div>
              <div className="text-[10px] text-slate-400">Universal Offline POS</div>
            </div>
          )}
        </button>

        {isMobile ? (
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          !isCollapsed && (
            <button
              onClick={toggleSidebar}
              title="Collapse Sidebar"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )
        )}
      </div>

      {/* Expand button when collapsed */}
      {!isMobile && isCollapsed && (
        <div className="flex justify-center pt-2.5">
          <button
            onClick={toggleSidebar}
            title="Expand Sidebar"
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleNavClick(item.id)}
              title={isCollapsed ? item.label : undefined}
              className={`group relative flex w-full items-center rounded-xl transition ${
                isCollapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'
              } ${
                active
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-950/50'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-white' : 'text-slate-400 group-hover:text-white'}`} />
              {!isCollapsed && (
                <span className="flex-1 truncate text-left text-xs font-semibold">
                  {item.label}
                </span>
              )}
              {item.badge > 0 && (
                <span
                  className={`${
                    isCollapsed
                      ? 'absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-400'
                      : 'rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950'
                  }`}
                >
                  {!isCollapsed && item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Operator & Status Footer */}
      <div className="shrink-0 border-t border-slate-800/80 p-2.5 space-y-2">
        <button
          onClick={() => {
            setTargetUser(null);
            setSwitchModalOpen(true);
            setMobileMenuOpen(false);
          }}
          title={isCollapsed ? `${activeUser?.name} (${activeUser?.role})` : 'Switch Staff Operator'}
          className={`flex w-full items-center rounded-xl bg-slate-900 hover:bg-slate-800 transition ${
            isCollapsed ? 'justify-center p-2' : 'gap-2.5 px-3 py-2'
          }`}
        >
          <UserCircle2 className="h-5 w-5 shrink-0 text-indigo-400" />
          {!isCollapsed && (
            <div className="min-w-0 flex-1 text-left">
              <div className="truncate text-xs font-bold text-slate-100">
                {activeUser?.name || 'Operator'}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-indigo-300">
                {activeUser?.role} • Switch
              </div>
            </div>
          )}
        </button>

        <div
          className={`flex items-center rounded-xl px-2.5 py-1.5 text-[11px] font-semibold ${
            isCollapsed ? 'justify-center' : 'justify-between'
          } ${
            isOnline ? 'bg-emerald-500/10 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
          }`}
          title={isOnline ? 'Online (Cloud Sync Ready)' : 'Offline Mode (Local IndexedDB Active)'}
        >
          <div className="flex items-center gap-1.5">
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {!isCollapsed && <span>{isOnline ? 'Online Ready' : 'Offline Mode'}</span>}
          </div>
          {!isCollapsed && (
            <span
              className={`h-2 w-2 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-amber-400'}`}
            />
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-100">
      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={`no-print hidden lg:flex shrink-0 flex-col border-r border-slate-800 transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          sidebarCollapsed ? 'w-[72px]' : 'w-60'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed, false)}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="animate-backdrop fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="animate-drawer-left relative z-10 flex w-64 flex-col shadow-2xl">
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Clean Slim Top Bar */}
        <header className="no-print flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              title="Open Menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm sm:text-base font-extrabold text-slate-900">
                {currentNav.label}
              </h1>
              <p className="hidden sm:block truncate text-[11px] text-slate-500">
                {currentNav.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeTab !== 'pos' && (
              <button
                onClick={() => setActiveTab('pos')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 transition"
              >
                <Plus className="h-3.5 w-3.5" /> New Bill
              </button>
            )}
            <button
              onClick={() => {
                setTargetUser(null);
                setSwitchModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <UserCircle2 className="h-4 w-4 text-indigo-600" />
              <span className="hidden sm:inline max-w-[100px] truncate">{activeUser?.name}</span>
              <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-indigo-700">
                {activeUser?.role}
              </span>
            </button>
          </div>
        </header>

        {/* Active Page Content */}
        <main className="no-print flex-1 overflow-hidden p-3 sm:p-4">
          <div key={activeTab} className="h-full animate-page-enter">
            {activeTab === 'dashboard' && <DashboardView />}
            {activeTab === 'pos' && <PosBillingView />}
            {activeTab === 'inventory' && <InventoryView />}
            {activeTab === 'khata' && <KhataLedgerView />}
            {activeTab === 'purchases' && <PurchasesView />}
            {activeTab === 'eod' && <EodRegisterView />}
            {activeTab === 'reports' && <ReportsView />}
            {activeTab === 'settings' && <SettingsView />}
          </div>
        </main>
      </div>

      <ToastContainer />

      {/* Switch Operator / PIN Modal */}
      {switchModalOpen && (
        <div className="animate-backdrop no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="animate-modal-pop w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4">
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
