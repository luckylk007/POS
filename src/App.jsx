import React, { useEffect, useMemo, useState } from 'react';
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
  MoreHorizontal,
  Download,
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

function MainShell() {
  const {
    ready,
    settings,
    activeUser,
    storeInfo,
    superAdmin,
    setActiveUser,
    logout,
    isOnline,
    activeTab,
    setActiveTab,
  } = useApp();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem('omnipos_sidebar_collapsed');
    if (saved !== null) return saved === 'true';
    return typeof window !== 'undefined' ? window.innerWidth < 1100 : false;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [localSetupOpen, setLocalSetupOpen] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [isStandalone, setIsStandalone] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true
      : false
  );

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onAppInstalled = () => {
      setInstallPromptEvent(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPromptEvent) return;
    installPromptEvent.prompt();
    try {
      await installPromptEvent.userChoice;
    } finally {
      setInstallPromptEvent(null);
    }
  };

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

  const isGateRoute =
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/gate';

  if (isGateRoute) {
    return superAdmin ? (
      <>
        <SuperAdminDashboard />
        <ToastContainer />
      </>
    ) : (
      <>
        <LoginScreen gateOnly />
        <ToastContainer />
      </>
    );
  }

  if (localSetupOpen) {
    return (
      <>
        <FirstTimeSetup
          onComplete={() => {
            localStorage.removeItem('omnipos_factory_reset');
            localStorage.removeItem('omnipos_active_user_id');
            setLocalSetupOpen(false);
            setActiveUser(null);
          }}
          onBackToLogin={() => setLocalSetupOpen(false)}
        />
        <ToastContainer />
      </>
    );
  }

  if (!activeUser) {
    return (
      <>
        <LoginScreen onOpenSetup={() => setLocalSetupOpen(true)} />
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
      subtitle: 'Store profile, password security & daily local backup',
      icon: Settings,
    },
  ];

  const currentNav = navItems.find((n) => n.id === activeTab) || navItems[0];
  const userInitials = (activeUser?.name || 'AD')
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleNavClick = (id) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
    setMoreSheetOpen(false);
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
          <div
            title={`${activeUser?.name || 'Admin'} (Store Admin)`}
            className={`flex flex-1 items-center rounded-2xl bg-[#312E37] ${
              isCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2'
            }`}
          >
            {isCollapsed ? (
              <ShieldCheck className="h-4 w-4 text-[#DBD3F5]" />
            ) : (
              <div className="min-w-0 text-left">
                <div className="truncate text-xs font-bold text-white">
                  {activeUser?.name || 'Store Admin'}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-[#DBD3F5]">
                  Store Admin
                </div>
              </div>
            )}
          </div>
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
    <div className="flex h-[100dvh] overflow-hidden bg-[#F5F6FA] text-[#222026]">
      {/* Floating Collapsible Tablet & Desktop Left Sidebar */}
      <aside
        className={`no-print hidden md:flex shrink-0 flex-col p-3 pr-0 transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          sidebarCollapsed ? 'w-[84px]' : 'w-[248px]'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed, false)}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex p-3 md:hidden">
          <div
            className="animate-backdrop fixed inset-0 bg-[#222026]/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="animate-drawer-left relative z-10 flex w-68 max-w-[82vw] flex-col">
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        {/* Native-feel Top Header */}
        <header className="no-print pt-safe flex h-[60px] md:h-[68px] shrink-0 items-center justify-between gap-2 px-3.5 sm:px-6 border-b border-[#ECECEF]/70 md:border-b-0 bg-white/80 md:bg-transparent backdrop-blur-md md:backdrop-blur-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#ECECEF] bg-white text-[#222026] shadow-2xs hover:bg-slate-50 md:hidden"
              title="Open Menu"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg sm:text-2xl font-bold tracking-tight text-[#222026]">
                {currentNav.label}
              </h1>
              <p className="hidden md:block truncate text-xs text-[#8E8D94]">
                {currentNav.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {installPromptEvent && !isStandalone && (
              <button
                onClick={handleInstallApp}
                title="Install App on Home Screen"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#EDE9FA] px-2.5 sm:px-3 text-xs font-bold text-[#222026] hover:bg-[#DBD3F5] transition"
              >
                <Download className="h-3.5 w-3.5 text-[#877FC1]" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            {activeTab !== 'pos' && (
              <button
                onClick={() => setActiveTab('pos')}
                className="inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-xl sm:rounded-2xl bg-[#222026] px-3 sm:px-4 text-xs font-bold text-white shadow-xs hover:bg-[#34313B] transition"
              >
                <Plus className="h-3.5 w-3.5 text-[#DBD3F5]" />
                <span className="hidden sm:inline">New Bill</span>
                <span className="sm:hidden">Bill</span>
              </button>
            )}

            <button
              onClick={() => setActiveTab('inventory')}
              title={
                lowStockCount > 0
                  ? `${lowStockCount} low-stock alert(s)`
                  : 'Inventory alerts'
              }
              className="relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl sm:rounded-2xl border border-[#ECECEF] bg-white text-[#222026] hover:bg-[#EDE9FA]/60 transition"
            >
              <Bell className="h-4 w-4" />
              {lowStockCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white">
                  {lowStockCount}
                </span>
              )}
            </button>

            <div
              className="hidden sm:flex items-center gap-2 rounded-2xl border border-[#ECECEF] bg-white p-1 pr-3"
              title="Signed in Store Admin"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#877FC1] to-[#222026] text-xs font-bold text-white">
                {userInitials}
              </div>
              <div className="hidden lg:block text-left">
                <div className="text-xs font-bold leading-none text-[#222026] max-w-[90px] truncate">
                  {activeUser?.name}
                </div>
                <div className="mt-0.5 text-[10px] font-semibold uppercase text-[#877FC1]">
                  Store Admin
                </div>
              </div>
            </div>

            <button
              onClick={logout}
              title="Logout"
              className="hidden sm:flex h-10 items-center gap-1.5 rounded-2xl border border-[#ECECEF] bg-white px-3 text-xs font-bold text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden md:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* Active Page Content */}
        <main className="no-print flex-1 flex flex-col overflow-hidden px-3 pt-2.5 pb-[74px] sm:px-5 md:pt-0 md:pb-5">
          {subDaysLeft !== null && subDaysLeft <= 15 && (
            <div className="mb-2.5 flex shrink-0 items-center justify-between rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-[11px] sm:text-xs font-semibold text-amber-900">
              <span>
                Subscription Reminder: <b>{storeInfo.planName}</b> expires in{' '}
                <b>{Math.max(0, subDaysLeft)} day(s)</b> ({storeInfo.subscriptionExpiresAt}).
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

      {/* Native Mobile Bottom Navigation Bar (< 768px) */}
      <nav className="no-print md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#222026]/95 backdrop-blur-lg text-white pb-safe shadow-2xl">
        <div className="grid grid-cols-5 items-center px-1 pt-1.5">
          {[
            { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
            { id: 'pos', label: 'POS', icon: ShoppingBag },
            { id: 'inventory', label: 'Stock', icon: Package, badge: lowStockCount },
            { id: 'khata', label: 'Khata', icon: BookOpen },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className="relative flex flex-col items-center justify-center gap-0.5 py-1.5"
              >
                <div
                  className={`flex h-8 w-12 items-center justify-center rounded-2xl transition ${
                    active ? 'bg-white text-[#222026] shadow-xs' : 'text-[#A09EAB]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </div>
                <span
                  className={`text-[10px] font-semibold ${
                    active ? 'text-white' : 'text-[#A09EAB]'
                  }`}
                >
                  {item.label}
                </span>
                {item.badge > 0 && (
                  <span className="absolute right-3 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#877FC1] px-1 text-[9px] font-extrabold text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          <button
            onClick={() => setMoreSheetOpen(true)}
            className="relative flex flex-col items-center justify-center gap-0.5 py-1.5"
          >
            <div
              className={`flex h-8 w-12 items-center justify-center rounded-2xl transition ${
                ['purchases', 'eod', 'reports', 'settings'].includes(activeTab)
                  ? 'bg-white text-[#222026] shadow-xs'
                  : 'text-[#A09EAB]'
              }`}
            >
              <MoreHorizontal className="h-[18px] w-[18px]" />
            </div>
            <span
              className={`text-[10px] font-semibold ${
                ['purchases', 'eod', 'reports', 'settings'].includes(activeTab)
                  ? 'text-white'
                  : 'text-[#A09EAB]'
              }`}
            >
              More
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet */}
      {moreSheetOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-end md:hidden">
          <div
            className="animate-backdrop fixed inset-0 bg-[#222026]/55 backdrop-blur-xs"
            onClick={() => setMoreSheetOpen(false)}
          />
          <div className="animate-sheet-up relative z-10 w-full rounded-t-3xl bg-white p-5 pb-safe shadow-2xl space-y-4">
            <div className="mx-auto h-1 w-10 rounded-full bg-slate-300" />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#222026] text-xs font-bold text-white">
                  {userInitials}
                </div>
                <div>
                  <div className="text-sm font-bold text-[#222026]">{settings.storeName}</div>
                  <div className="text-[11px] text-[#8E8D94]">
                    {activeUser?.name} • {isOnline ? 'Online' : 'Offline Mode'}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setMoreSheetOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {navItems
                .filter((n) => ['purchases', 'eod', 'reports', 'settings'].includes(n.id))
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNavClick(item.id)}
                      className={`flex items-center gap-2.5 rounded-2xl border p-3.5 text-left text-xs font-bold transition ${
                        active
                          ? 'border-[#877FC1] bg-[#F4F2FC] text-[#222026]'
                          : 'border-[#ECECEF] bg-[#F8F8FC] text-[#222026] hover:bg-[#F4F2FC]'
                      }`}
                    >
                      <Icon className="h-4.5 w-4.5 text-[#877FC1] shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </div>

            <div className="flex items-center gap-2 pt-1">
              {installPromptEvent && !isStandalone && (
                <button
                  onClick={() => {
                    setMoreSheetOpen(false);
                    handleInstallApp();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#222026] py-3 text-xs font-bold text-white"
                >
                  <Download className="h-4 w-4 text-[#DBD3F5]" /> Install Mobile App
                </button>
              )}
              <button
                onClick={() => {
                  setMoreSheetOpen(false);
                  logout();
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 py-3 text-xs font-bold text-rose-700"
              >
                <LogOut className="h-4 w-4" /> Logout
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer />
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
