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
  ShieldCheck,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  Plus,
  Bell,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { db } from './db/db';
import { AppProvider, useApp } from './context/AppContext';
import ToastContainer from './components/common/ToastContainer';
import FirstTimeSetup from './components/common/FirstTimeSetup';
import LoginScreen from './components/common/LoginScreen';
import SuperAdminDashboard from './components/admin/SuperAdminDashboard';
import DashboardView from './components/dashboard/DashboardView';
import PosBillingView from './components/pos/PosBillingView';
import InventoryView from './components/catalog/InventoryView';
import KhataLedgerView from './components/khata/KhataLedgerView';
import PurchasesView from './components/purchases/PurchasesView';
import EodRegisterView from './components/eod/EodRegisterView';
import ReportsView from './components/reports/ReportsView';
import SettingsView from './components/settings/SettingsView';
import { daysUntil } from './utils/formatters';
import { verifyLocalPassword } from './utils/passwordHash';
import { loginStoreWithServer } from './services/mysqlSyncService';

function MainShell() {
  const {
    ready,
    settings,
    users,
    activeUser,
    storeInfo,
    superAdmin,
    setActiveUser,
    switchUser,
    logout,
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
      <div className="flex h-screen items-center justify-center bg-[#F5F6FA] text-[#222026]">
        <div className="text-center space-y-3">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-[#877FC1] border-t-transparent" />
          <p className="text-sm font-semibold text-[#6F6D78]">Loading OmniPOS Offline Database...</p>
        </div>
      </div>
    );
  }

  if (superAdmin) {
    return (
      <>
        <SuperAdminDashboard />
        <ToastContainer />
      </>
    );
  }

  if (users.length === 0) {
    return (
      <>
        <FirstTimeSetup
          onComplete={() => {
            localStorage.removeItem('omnipos_factory_reset');
            localStorage.removeItem('omnipos_active_user_id');
            setActiveUser(null);
          }}
        />
        <ToastContainer />
      </>
    );
  }

  if (!activeUser) {
    return (
      <>
        <LoginScreen />
        <ToastContainer />
      </>
    );
  }

  const subDaysLeft = storeInfo?.subscriptionExpiresAt
    ? daysUntil(storeInfo.subscriptionExpiresAt)
    : null;

  const navItems = [
    {
      id: 'dashboard',
      label: 'Overview',
      subtitle: 'Detailed information about your store',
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
  const userInitials = (activeUser?.name || 'OP')
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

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

  const handlePinConfirm = async (e) => {
    e.preventDefault();
    if (!targetUser) return;
    const cleanPass = pinInput.trim();
    try {
      if (storeInfo?.storeCode && navigator.onLine) {
        const remote = await loginStoreWithServer({
          storeCode: storeInfo.storeCode,
          name: targetUser.name,
          password: cleanPass,
          apiBaseUrl: settings.mysqlApiBaseUrl,
        });
        if (remote?.ok && remote.user) {
          switchUser(remote.user);
          setTargetUser(null);
          setPinInput('');
          setSwitchModalOpen(false);
          return;
        }
      }
      const valid = await verifyLocalPassword(targetUser, cleanPass);
      if (valid) {
        switchUser(targetUser);
        setTargetUser(null);
        setPinInput('');
        setSwitchModalOpen(false);
      } else {
        addToast(`Incorrect password for ${targetUser.name}.`, 'error');
      }
    } catch (err) {
      addToast(err.message || `Incorrect password for ${targetUser.name}.`, 'error');
    }
  };

  const renderSidebarContent = (isCollapsed = false, isMobile = false) => (
    <div className="flex h-full flex-col rounded-[26px] bg-[#222026] text-white shadow-xl shadow-slate-900/10 select-none overflow-hidden">
      {/* Brand Mark Header */}
      <div
        className={`flex h-16 shrink-0 items-center px-3.5 ${
          isCollapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        <button
          onClick={() => handleNavClick('dashboard')}
          className="flex items-center gap-3 text-left min-w-0"
          title={settings.storeName}
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-white">
            <Sparkles className="h-5 w-5 text-[#DBD3F5]" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-white leading-tight">
                {settings.storeName}
              </div>
              <div className="text-[10px] text-[#9E9CA8]">OmniPOS Studio</div>
            </div>
          )}
        </button>

        {isMobile ? (
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-xl p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          !isCollapsed && (
            <button
              onClick={toggleSidebar}
              title="Collapse Sidebar"
              className="rounded-xl p-1.5 text-white/50 hover:bg-white/10 hover:text-white transition"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )
        )}
      </div>

      {/* Expand button when collapsed */}
      {!isMobile && isCollapsed && (
        <div className="flex justify-center pb-1">
          <button
            onClick={toggleSidebar}
            title="Expand Sidebar"
            className="rounded-xl p-2 text-white/50 hover:bg-white/10 hover:text-white transition"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleNavClick(item.id)}
              title={isCollapsed ? item.label : undefined}
              className={`group relative flex w-full items-center rounded-2xl transition-all duration-200 ${
                isCollapsed ? 'justify-center p-3' : 'gap-3 px-3.5 py-2.5'
              } ${
                active
                  ? 'bg-white text-[#222026] shadow-md'
                  : 'text-[#A09EAB] hover:bg-white/8 hover:text-white'
              }`}
            >
              <Icon
                className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                  active ? 'text-[#222026]' : 'text-[#A09EAB] group-hover:text-white'
                }`}
              />
              {!isCollapsed && (
                <span className="flex-1 truncate text-left text-[13px] font-semibold">
                  {item.label}
                </span>
              )}
              {item.badge > 0 && (
                <span
                  className={`${
                    isCollapsed
                      ? 'absolute right-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#877FC1] px-1 text-[9px] font-extrabold text-white'
                      : 'rounded-full bg-[#877FC1] px-2 py-0.5 text-[10px] font-bold text-white'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Status & Operator Switch Pill */}
      <div className="shrink-0 p-3 space-y-2 border-t border-white/10">
        <div
          className={`flex items-center rounded-2xl px-3 py-2 text-[11px] font-semibold ${
            isCollapsed ? 'justify-center' : 'justify-between'
          } ${isOnline ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}
          title={isOnline ? 'Online (Cloud Sync Ready)' : 'Offline Mode (Local IndexedDB Active)'}
        >
          <div className="flex items-center gap-1.5">
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {!isCollapsed && <span>{isOnline ? 'Online' : 'Offline'}</span>}
          </div>
          {!isCollapsed && (
            <span
              className={`h-2 w-2 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-amber-400'}`}
            />
          )}
        </div>

        <div className="flex gap-1.5">
          <button
            onClick={() => {
              setTargetUser(null);
              setSwitchModalOpen(true);
              setMobileMenuOpen(false);
            }}
            title={isCollapsed ? `${activeUser?.name} (${activeUser?.role}) — Switch` : 'Switch Operator'}
            className={`flex flex-1 items-center rounded-2xl bg-[#312E37] hover:bg-[#3C3944] transition ${
              isCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2'
            }`}
          >
            {isCollapsed ? (
              <ShieldCheck className="h-4 w-4 text-[#DBD3F5]" />
            ) : (
              <>
                <div className="min-w-0 text-left">
                  <div className="truncate text-xs font-bold text-white">
                    {activeUser?.name || 'Operator'}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-[#DBD3F5]">
                    {activeUser?.role} • Switch
                  </div>
                </div>
              </>
            )}
          </button>
          {!isCollapsed && (
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                logout();
              }}
              title="Logout"
              className="flex items-center justify-center rounded-2xl bg-rose-500/15 px-3 text-rose-300 hover:bg-rose-500/25 hover:text-rose-200 transition"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
        {isCollapsed && (
          <button
            onClick={() => logout()}
            title="Logout"
            className="flex w-full items-center justify-center rounded-2xl bg-rose-500/15 p-2.5 text-rose-300 hover:bg-rose-500/25 hover:text-rose-200 transition"
          >
            <LogOut className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#F5F6FA] text-[#222026]">
      {/* Floating Collapsible Desktop Left Sidebar */}
      <aside
        className={`no-print hidden lg:flex shrink-0 flex-col p-3 pr-0 transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          sidebarCollapsed ? 'w-[86px]' : 'w-[252px]'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed, false)}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex p-3 lg:hidden">
          <div
            className="animate-backdrop fixed inset-0 bg-[#222026]/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="animate-drawer-left relative z-10 flex w-64 flex-col">
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Clean Editorial Top Header */}
        <header className="no-print flex h-[70px] shrink-0 items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#ECECEF] bg-white text-[#222026] shadow-2xs hover:bg-slate-50 lg:hidden"
              title="Open Menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-xl sm:text-2xl font-semibold tracking-tight text-[#222026]">
                {currentNav.label}
              </h1>
              <p className="hidden sm:block truncate text-xs text-[#8E8D94]">
                {currentNav.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {activeTab !== 'pos' && (
              <button
                onClick={() => setActiveTab('pos')}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-[#222026] px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#34313B] transition"
              >
                <Plus className="h-3.5 w-3.5 text-[#DBD3F5]" /> New Bill
              </button>
            )}

            <button
              onClick={() => setActiveTab('inventory')}
              title={
                lowStockCount > 0
                  ? `${lowStockCount} low-stock alert(s)`
                  : 'Inventory alerts'
              }
              className="relative flex h-10 w-10 items-center justify-center rounded-2xl border border-[#ECECEF] bg-white text-[#222026] hover:bg-[#EDE9FA]/60 transition"
            >
              <Bell className="h-4 w-4" />
              {lowStockCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white">
                  {lowStockCount}
                </span>
              )}
            </button>

            <button
              onClick={() => {
                setTargetUser(null);
                setSwitchModalOpen(true);
              }}
              className="flex items-center gap-2 rounded-2xl border border-[#ECECEF] bg-white p-1 pr-3 hover:border-[#877FC1] transition"
              title="Switch Staff Operator"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#877FC1] to-[#222026] text-xs font-bold text-white">
                {userInitials}
              </div>
              <div className="hidden md:block text-left">
                <div className="text-xs font-bold leading-none text-[#222026] max-w-[90px] truncate">
                  {activeUser?.name}
                </div>
                <div className="mt-0.5 text-[10px] font-semibold uppercase text-[#877FC1]">
                  {activeUser?.role}
                </div>
              </div>
            </button>

            <button
              onClick={logout}
              title="Logout"
              className="flex h-10 items-center gap-1.5 rounded-2xl border border-[#ECECEF] bg-white px-3 text-xs font-bold text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* Active Page Content */}
        <main className="no-print flex-1 flex flex-col overflow-hidden px-4 pb-4 sm:px-6 sm:pb-5">
          {subDaysLeft !== null && subDaysLeft <= 15 && (
            <div className="mb-3 flex shrink-0 items-center justify-between rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900">
              <span>
                Subscription Reminder: Your <b>{storeInfo.planName}</b> plan expires in{' '}
                <b>{Math.max(0, subDaysLeft)} day(s)</b> ({storeInfo.subscriptionExpiresAt}). Contact your provider to renew.
              </span>
            </div>
          )}
          <div key={activeTab} className="flex-1 overflow-hidden animate-page-enter">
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
        <div className="animate-backdrop no-print fixed inset-0 z-50 flex items-center justify-center bg-[#222026]/55 p-4 backdrop-blur-xs">
          <div className="animate-modal-pop w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-[#222026]">
                <ShieldCheck className="h-5 w-5 text-[#877FC1]" />
                <span>Switch Staff Operator</span>
              </div>
              <button onClick={() => setSwitchModalOpen(false)}>
                <X className="h-5 w-5 text-[#8E8D94]" />
              </button>
            </div>

            {!targetUser ? (
              <div className="space-y-2">
                <p className="text-xs text-[#8E8D94]">
                  Select an operator profile and enter their security PIN to switch.
                </p>
                {users.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => handleUserPick(u)}
                    className={`flex w-full items-center justify-between rounded-2xl border p-3 text-left text-sm transition ${
                      u.id === activeUser?.id
                        ? 'border-[#877FC1] bg-[#EDE9FA]/60 font-bold text-[#222026]'
                        : 'border-[#ECECEF] hover:bg-[#F5F6FA]'
                    }`}
                  >
                    <span>{u.name}</span>
                    <span className="rounded-lg bg-[#222026] px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                      {u.role}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <form onSubmit={handlePinConfirm} className="space-y-3">
                <div className="text-xs text-[#6F6D78]">
                  Enter Password / PIN for <b>{targetUser.name}</b> ({targetUser.role.toUpperCase()}):
                </div>
                <input
                  type="password"
                  autoFocus
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-2xl border border-[#DCDCE2] px-3 py-2.5 text-center text-base tracking-wider focus:border-[#877FC1] focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setTargetUser(null)}
                    className="rounded-xl border border-[#DCDCE2] px-4 py-2 text-xs font-semibold text-[#222026]"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#222026] px-4 py-2 text-xs font-bold text-white hover:bg-[#35323C]"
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
