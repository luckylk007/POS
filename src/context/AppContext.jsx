import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_SETTINGS, db, getAllSettings } from '../db/db';
import { initializeDatabase } from '../db/seedData';
import { checkAndRunDailyLocalBackup } from '../services/backupService';
import { checkAndRunDailyDriveBackup } from '../services/googleDriveService';
import {
  clearStoreSession,
  getStoreSession,
  getSuperAdminSession,
  registerMysqlAutoSyncHooks,
  runStartupMysqlSync,
  saveSuperAdminSession,
  setSubscriptionBlockedHandler,
  syncWithMysql,
} from '../services/mysqlSyncService';
import { verifyLocalPassword } from '../utils/passwordHash';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [activeUser, setActiveUser] = useState(null);
  const [storeInfo, setStoreInfo] = useState(() => getStoreSession()?.store || null);
  const [superAdmin, setSuperAdmin] = useState(() => getSuperAdminSession()?.superAdmin || null);
  const [subscriptionError, setSubscriptionError] = useState('');
  const [toasts, setToasts] = useState([]);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [activeTab, setActiveTab] = useState('dashboard');

  const settings = useLiveQuery(async () => {
    return getAllSettings();
  }, [], DEFAULT_SETTINGS);

  const users = useLiveQuery(() => db.users.toArray(), [], []);

  const addToast = useCallback((message, type = 'info', duration = 4000) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    if (duration > 0) {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    }
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('omnipos_active_user_id');
    clearStoreSession();
    setActiveUser(null);
    setStoreInfo(null);
    addToast('Logged out successfully.', 'info');
  }, [addToast]);

  useEffect(() => {
    setSubscriptionBlockedHandler((msg) => {
      setSubscriptionError(msg);
      localStorage.removeItem('omnipos_active_user_id');
      clearStoreSession();
      setActiveUser(null);
      setStoreInfo(null);
      addToast(msg, 'error', 7000);
    });
    return () => setSubscriptionBlockedHandler(null);
  }, [addToast]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await initializeDatabase();
        const allUsers = await db.users.toArray();
        const savedUserId = localStorage.getItem('omnipos_active_user_id');
        const initialUser = savedUserId
          ? allUsers.find((u) => u.id === savedUserId && u.isActive) || null
          : null;
        if (mounted) {
          setActiveUser(initialUser);
          setReady(true);
        }

        registerMysqlAutoSyncHooks();

        if (initialUser) {
          const mysqlRes = await runStartupMysqlSync();
          if (mysqlRes && !mysqlRes.queued && mounted && mysqlRes.totalRestored > 0) {
            addToast(
              `Real-time MySQL synced (${mysqlRes.totalRestored} update(s)).`,
              'success',
              3000
            );
          }
          if (mysqlRes?.store && mounted) {
            setStoreInfo(mysqlRes.store);
          }
        }

        const localRes = await checkAndRunDailyLocalBackup(true);
        if (localRes && mounted) {
          addToast(`Daily auto-backup downloaded: ${localRes.filename}`, 'success', 5000);
        }

        const driveRes = await checkAndRunDailyDriveBackup();
        if (driveRes?.uploaded && mounted) {
          addToast(`Daily Google Drive backup synced (${driveRes.file?.name})`, 'success', 5000);
        }
      } catch (err) {
        console.error('Initialization failed:', err);
        if (mounted) setReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [addToast]);

  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (activeUser) {
        const mysqlRes = await runStartupMysqlSync().catch(() => null);
        if (mysqlRes && !mysqlRes.queued) {
          addToast('Offline changes synced to Hostinger MySQL.', 'success');
        }
      }
      const driveRes = await checkAndRunDailyDriveBackup();
      if (driveRes?.uploaded) {
        addToast(`Queued Google Drive backup synced: ${driveRes.file?.name}`, 'success');
      }
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [addToast, activeUser]);

  // Real-time Delta Sync every 4s (only when logged into a store & tab is visible)
  useEffect(() => {
    const mysqlTimer = setInterval(() => {
      if (activeUser && navigator.onLine && document.visibilityState === 'visible') {
        syncWithMysql({ forcePull: true })
          .then((res) => {
            if (res?.store) setStoreInfo(res.store);
          })
          .catch(() => {});
      }
    }, 4_000);

    const handleVisibilityOrFocus = () => {
      if (activeUser && navigator.onLine && document.visibilityState === 'visible') {
        syncWithMysql({ forcePull: true })
          .then((res) => {
            if (res?.store) setStoreInfo(res.store);
          })
          .catch(() => {});
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const backupTimer = setInterval(async () => {
      const localRes = await checkAndRunDailyLocalBackup(false);
      if (localRes) {
        addToast(`Scheduled daily backup downloaded: ${localRes.filename}`, 'success', 5000);
      }
    }, 60_000);

    return () => {
      clearInterval(mysqlTimer);
      clearInterval(backupTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [addToast, activeUser]);

  const switchUser = useCallback(
    (user) => {
      setActiveUser(user);
      if (user?.id) {
        localStorage.setItem('omnipos_active_user_id', user.id);
      }
      addToast(`Switched active operator to ${user.name} (${user.role.toUpperCase()})`, 'info');
    },
    [addToast]
  );

  const loginUser = useCallback(
    (user, store = null) => {
      setSubscriptionError('');
      setActiveUser(user);
      if (store) setStoreInfo(store);
      if (user?.id) {
        localStorage.setItem('omnipos_active_user_id', user.id);
      }
      addToast(`Signed in as ${user.name} (${user.role.toUpperCase()})`, 'success');
    },
    [addToast]
  );

  const loginSuperAdmin = useCallback(
    (sa) => {
      setSuperAdmin(sa);
      addToast(`Welcome Super Admin (${sa.username})`, 'success');
    },
    [addToast]
  );

  const logoutSuperAdmin = useCallback(() => {
    saveSuperAdminSession(null);
    setSuperAdmin(null);
    addToast('Signed out of Super Admin console.', 'info');
  }, [addToast]);

  const isAdmin = activeUser?.role === 'admin';

  const verifyAdminPin = useCallback(
    async (pin) => {
      const admins = users.filter((u) => u.isActive && u.role === 'admin');
      for (const adm of admins) {
        if (await verifyLocalPassword(adm, pin)) {
          return true;
        }
      }
      return false;
    },
    [users]
  );

  return (
    <AppContext.Provider
      value={{
        ready,
        settings,
        users,
        activeUser,
        setActiveUser,
        storeInfo,
        superAdmin,
        subscriptionError,
        isAdmin,
        switchUser,
        loginUser,
        logout,
        loginSuperAdmin,
        logoutSuperAdmin,
        verifyAdminPin,
        toasts,
        addToast,
        dismissToast,
        isOnline,
        activeTab,
        setActiveTab,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
