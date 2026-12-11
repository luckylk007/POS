import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_SETTINGS, db, getAllSettings } from '../db/db';
import { initializeDatabase } from '../db/seedData';
import { checkAndRunDailyLocalBackup } from '../services/backupService';
import { checkAndRunDailyDriveBackup } from '../services/googleDriveService';
import { registerMysqlAutoSyncHooks, runStartupMysqlSync } from '../services/mysqlSyncService';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [activeUser, setActiveUser] = useState(null);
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

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await initializeDatabase();
        const allUsers = await db.users.toArray();
        const savedUserId = localStorage.getItem('omnipos_active_user_id');
        const initialUser =
          allUsers.find((u) => u.id === savedUserId && u.isActive) ||
          allUsers.find((u) => u.role === 'admin' && u.isActive) ||
          allUsers[0] ||
          null;
        if (mounted) {
          setActiveUser(initialUser);
          setReady(true);
        }

        // Register Hostinger MySQL auto-sync Dexie hooks
        registerMysqlAutoSyncHooks();

        // Startup sync with Hostinger MySQL if enabled
        const mysqlRes = await runStartupMysqlSync();
        if (mysqlRes && !mysqlRes.queued && mounted) {
          addToast('Synced store data with Hostinger MySQL.', 'success', 3500);
        }

        // Daily automatic local backup check on startup
        const localRes = await checkAndRunDailyLocalBackup(true);
        if (localRes && mounted) {
          addToast(`Daily auto-backup downloaded: ${localRes.filename}`, 'success', 5000);
        }

        // Daily automatic Google Drive backup check on startup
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

  // Monitor online/offline status & retry queued Drive backups
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      const mysqlRes = await runStartupMysqlSync().catch(() => null);
      if (mysqlRes && !mysqlRes.queued) {
        addToast('Offline changes synced to Hostinger MySQL.', 'success');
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
  }, [addToast]);

  // Periodic check every 60s for configured daily local backup closing time
  useEffect(() => {
    const timer = setInterval(async () => {
      const localRes = await checkAndRunDailyLocalBackup(false);
      if (localRes) {
        addToast(`Scheduled daily backup downloaded: ${localRes.filename}`, 'success', 5000);
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [addToast]);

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

  const isAdmin = activeUser?.role === 'admin';

  const verifyAdminPin = useCallback(
    (pin) => {
      return users.some((u) => u.isActive && u.role === 'admin' && u.pin === String(pin).trim());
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
        isAdmin,
        switchUser,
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
