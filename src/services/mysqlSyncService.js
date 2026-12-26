import { ALL_TABLES, clearAllDatabaseData, db, getAllSettings, saveSettingsBulk, setSetting } from '../db/db';
import { hashLocalVerifier } from '../utils/passwordHash';

const STORE_SESSION_KEY = 'omnipos_store_session';
const SUPER_SESSION_KEY = 'omnipos_super_session';
const ACTIVE_STORE_ID_KEY = 'omnipos_active_store_id';

let isApplyingRemotePull = false;
let hooksRegistered = false;
let debounceTimer = null;
let activeSyncPromise = null;
let subscriptionBlockedHandler = null;

export function setSubscriptionBlockedHandler(fn) {
  subscriptionBlockedHandler = fn;
}

export function normalizeApiBase(rawUrl) {
  const fallback = typeof window !== 'undefined' ? `${window.location.origin}/api` : '/api';
  return (rawUrl || fallback).trim().replace(/\/+$/, '');
}

export function getStoreSession() {
  try {
    const raw = localStorage.getItem(STORE_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveStoreSession(session) {
  try {
    if (!session) {
      localStorage.removeItem(STORE_SESSION_KEY);
      return;
    }
    localStorage.setItem(STORE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export function clearStoreSession() {
  localStorage.removeItem(STORE_SESSION_KEY);
}

export function getSuperAdminSession() {
  try {
    const raw = sessionStorage.getItem(SUPER_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSuperAdminSession(session) {
  try {
    if (!session) sessionStorage.removeItem(SUPER_SESSION_KEY);
    else sessionStorage.setItem(SUPER_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

function getStoreKey(suffix, storeId) {
  const sid = storeId || getStoreSession()?.store?.id || 'local';
  return `omnipos_${suffix}_${sid}`;
}

function getLastSince(storeId) {
  try {
    return Number(localStorage.getItem(getStoreKey('since', storeId)) || 0);
  } catch {
    return 0;
  }
}

function setLastSince(val, storeId) {
  try {
    localStorage.setItem(getStoreKey('since', storeId), String(val || 0));
  } catch {
    // ignore
  }
}

function getDirtyKeys(storeId) {
  try {
    const raw = localStorage.getItem(getStoreKey('dirty_keys', storeId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function addDirtyKey(table, id, storeId) {
  if (!table || id === undefined || id === null) return;
  try {
    const list = getDirtyKeys(storeId);
    const idStr = String(id);
    if (!list.some((x) => x.table === table && x.id === idStr)) {
      list.push({ table, id: idStr });
      localStorage.setItem(getStoreKey('dirty_keys', storeId), JSON.stringify(list));
    }
  } catch {
    // ignore
  }
}

function clearDirtyKeys(storeId) {
  localStorage.removeItem(getStoreKey('dirty_keys', storeId));
}

function getTombstones(storeId) {
  try {
    const raw = localStorage.getItem(getStoreKey('tombstones', storeId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function addTombstone(table, id, storeId) {
  if (!table || id === undefined || id === null || table === 'settings') return;
  try {
    const list = getTombstones(storeId);
    const idStr = String(id);
    if (!list.some((x) => x.table === table && x.id === idStr)) {
      list.push({ table, id: idStr });
      localStorage.setItem(getStoreKey('tombstones', storeId), JSON.stringify(list.slice(-500)));
    }
  } catch {
    // ignore
  }
}

function clearTombstones(storeId) {
  localStorage.removeItem(getStoreKey('tombstones', storeId));
}

async function rawApiFetch(apiBaseUrl, endpoint, { token = '', method = 'GET', body = undefined, keepalive = false } = {}) {
  const base = normalizeApiBase(apiBaseUrl);
  const sep = endpoint.includes('?') ? '&' : '?';
  const url = `${base}/${endpoint}${sep}_ts=${Date.now()}`;

  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
    headers['X-Session-Token'] = token;
  }

  const res = await fetch(url, {
    method,
    cache: 'no-store',
    keepalive,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const err = new Error(`Non-JSON response (${res.status})`);
    err.isUnavailable = true;
    throw err;
  }

  if (res.status === 403 && json?.code === 'SUBSCRIPTION_INACTIVE') {
    subscriptionBlockedHandler?.(json.error || 'Store subscription inactive.');
    const err = new Error(json.error);
    err.code = 'SUBSCRIPTION_INACTIVE';
    throw err;
  }

  if (!res.ok || !json.ok) {
    if (res.status === 500 && String(json?.error || '').includes('Missing api/config.php')) {
      const err = new Error(json.error);
      err.isUnavailable = true;
      throw err;
    }
    const err = new Error(json?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = json?.code;
    throw err;
  }

  return json;
}

export async function testMysqlConnection(apiBaseUrl) {
  const session = getStoreSession();
  return rawApiFetch(apiBaseUrl || session?.apiBaseUrl, 'health.php', {
    token: session?.token || '',
  });
}

export const DEFAULT_BACKUP_CONFIG = {
  visibility: {
    mysqlSync: false,
    jsonExport: false,
    jsonImport: false,
    googleDrive: false,
  },
  mysqlAutoSync: true,
  mysqlApiBaseUrl: '',
  dailyLocalBackupEnabled: false,
  dailyLocalBackupTime: '21:00',
  googleClientId: '',
  googleDriveAutoBackupEnabled: false,
  googleDriveAutoPruneCount: 15,
  updatedAt: 0,
};

async function applyStoreBackupConfigToLocalSettings(store, force = false) {
  const bc = store?.backupConfig;
  if (!bc || !store?.id) return;

  const appliedKey = getStoreKey('bc_applied', store.id);
  const lastApplied = Number(localStorage.getItem(appliedKey) || 0);
  const remoteUpdatedAt = Number(bc.updatedAt || 0);

  if (!force && remoteUpdatedAt <= lastApplied) return;

  const updates = {
    mysqlAutoSync: bc.mysqlAutoSync !== false,
    dailyLocalBackupEnabled: Boolean(bc.dailyLocalBackupEnabled),
    dailyLocalBackupTime: bc.dailyLocalBackupTime || '21:00',
    googleClientId: bc.googleClientId || '',
    googleDriveAutoBackupEnabled: Boolean(bc.googleDriveAutoBackupEnabled),
    googleDriveAutoPruneCount: Number(bc.googleDriveAutoPruneCount || 15),
  };
  if (bc.mysqlApiBaseUrl) {
    updates.mysqlApiBaseUrl = bc.mysqlApiBaseUrl;
  }

  await saveSettingsBulk(updates);
  localStorage.setItem(appliedKey, String(remoteUpdatedAt || Date.now()));
}

async function applyRemoteDataResetIfNeeded(store, storeId) {
  const resetAt = Number(store?.backupConfig?.dataResetAt || 0);
  const resetTables = Array.isArray(store?.backupConfig?.lastResetTables)
    ? store.backupConfig.lastResetTables
    : [];
  if (!resetAt || resetTables.length === 0 || !storeId) return false;

  const ackKey = getStoreKey('reset_ack', storeId);
  const lastAck = Number(localStorage.getItem(ackKey) || 0);
  if (resetAt <= lastAck) return false;

  const validTables = resetTables.filter((t) => ALL_TABLES.includes(t) && t !== 'users' && t !== 'settings');
  if (validTables.length > 0) {
    const handles = validTables.map((t) => db[t]);
    await db.transaction('rw', handles, async () => {
      for (const t of validTables) {
        await db[t].clear();
      }
    });

    // Clear dirty keys and tombstones for reset tables so stale local data is never pushed back
    const remainingDirty = getDirtyKeys(storeId).filter((d) => !validTables.includes(d.table));
    localStorage.setItem(getStoreKey('dirty_keys', storeId), JSON.stringify(remainingDirty));
    const remainingTombs = getTombstones(storeId).filter((t) => !validTables.includes(t.table));
    localStorage.setItem(getStoreKey('tombstones', storeId), JSON.stringify(remainingTombs));
    setLastSince(0, storeId);
  }

  localStorage.setItem(ackKey, String(resetAt));
  return true;
}

/**
 * Authenticates a store admin against Hostinger auth.php.
 * Guarantees strict cross-store isolation: switching Store ID wipes local IndexedDB before pulling.
 */
export async function loginStoreWithServer({ storeCode, name, password, apiBaseUrl }) {
  if (!navigator.onLine) return { fallbackLocal: true };
  const base = normalizeApiBase(apiBaseUrl);

  try {
    const res = await rawApiFetch(base, 'auth.php?action=login', {
      method: 'POST',
      body: { storeCode: storeCode.trim(), name: name.trim(), password },
    });

    const newStoreId = res.store.id;
    const prevStoreId = localStorage.getItem(ACTIVE_STORE_ID_KEY);

    isApplyingRemotePull = true;
    try {
      // Strict multi-tenant isolation: never allow Store A's cached data into Store B!
      if (prevStoreId && prevStoreId !== newStoreId) {
        await clearAllDatabaseData();
      }
      localStorage.setItem(ACTIVE_STORE_ID_KEY, newStoreId);
      localStorage.setItem('omnipos_last_store_code', res.store.storeCode);

      const verifier = await hashLocalVerifier(res.user.id, password);
      const localUser = {
        ...res.user,
        passwordVerifier: verifier,
      };
      await db.users.put(localUser);

      saveStoreSession({
        token: res.token,
        store: res.store,
        userId: res.user.id,
        apiBaseUrl: base,
      });

      await saveSettingsBulk({
        mysqlEnabled: true,
        mysqlApiBaseUrl: base,
        mysqlAutoSync: res.store?.backupConfig?.mysqlAutoSync !== false,
        storeName: res.store.storeName,
      });
      await applyRemoteDataResetIfNeeded(res.store, newStoreId);
      await applyStoreBackupConfigToLocalSettings(res.store, true);
    } finally {
      isApplyingRemotePull = false;
    }

    // Perform initial delta pull (or push local bootstrap if this is a fresh store)
    const prodCount = await db.products.count();
    const saleCount = await db.sales.count();
    if (getLastSince(newStoreId) === 0 && (prodCount > 0 || saleCount > 0)) {
      await pushAllLocalToMysql();
    }
    await syncWithMysql({ forcePull: true });

    const finalUser = await db.users.get(res.user.id);
    return { ok: true, user: finalUser || res.user, store: res.store };
  } catch (err) {
    if (err.isUnavailable) {
      return { fallbackLocal: true };
    }
    throw err;
  }
}

export async function changeOwnPassword({ currentPassword, newPassword, user }) {
  const session = getStoreSession();
  if (session?.token && navigator.onLine) {
    await rawApiFetch(session.apiBaseUrl, 'auth.php?action=change_password', {
      token: session.token,
      method: 'POST',
      body: { currentPassword, newPassword },
    });
  }
  const verifier = await hashLocalVerifier(user.id, newPassword);
  isApplyingRemotePull = true;
  try {
    await db.users.update(user.id, { passwordVerifier: verifier, pin: undefined });
  } finally {
    isApplyingRemotePull = false;
  }
}

export async function verifyAdminWithServer(password) {
  const session = getStoreSession();
  if (!session?.token || !navigator.onLine) return { fallbackLocal: true };
  try {
    await rawApiFetch(session.apiBaseUrl, 'auth.php?action=verify_admin', {
      token: session.token,
      method: 'POST',
      body: { password },
    });
    return { ok: true };
  } catch (err) {
    if (err.isUnavailable) return { fallbackLocal: true };
    if (err.status === 401) return { ok: false };
    return { fallbackLocal: true };
  }
}

/**
 * Delta Push: Sends ONLY dirty records + deletions for the current store.
 */
export async function pushDeltaToMysql() {
  const session = getStoreSession();
  if (!session?.token || !session?.store?.id) return null;

  const storeId = session.store.id;
  if (!navigator.onLine) {
    isApplyingRemotePull = true;
    try {
      await setSetting('pendingMysqlSync', true);
      await setSetting('lastMysqlSyncStatus', 'Queued (offline)');
    } finally {
      isApplyingRemotePull = false;
    }
    return { queued: true };
  }

  const dirtyList = getDirtyKeys(storeId);
  const tombstones = getTombstones(storeId);
  if (dirtyList.length === 0 && tombstones.length === 0) {
    return { ok: true, upserted: 0, deleted: 0 };
  }

  const data = {};
  for (const item of dirtyList) {
    if (!ALL_TABLES.includes(item.table)) continue;
    // Never sync local password verifiers up via generic sync; user changes go through auth.php
    if (item.table === 'users') continue;
    if (
      item.table === 'settings' &&
      ['lastMysqlSyncAt', 'lastMysqlSyncStatus', 'pendingMysqlSync', 'mysqlApiBaseUrl', 'mysqlEnabled', 'mysqlAutoSync'].includes(item.id)
    ) {
      continue;
    }

    const row = await db[item.table].get(item.id);
    if (row) {
      if (!data[item.table]) data[item.table] = [];
      data[item.table].push(row);
    }
  }

  const result = await rawApiFetch(session.apiBaseUrl, 'sync.php?action=push', {
    token: session.token,
    method: 'POST',
    keepalive: true,
    body: { data, tombstones },
  });

  clearDirtyKeys(storeId);
  clearTombstones(storeId);

  isApplyingRemotePull = true;
  try {
    await saveSettingsBulk({
      lastMysqlSyncAt: new Date().toISOString(),
      lastMysqlSyncStatus: `Delta Synced ↑ (${result.upserted} saved)`,
      pendingMysqlSync: false,
    });
  } finally {
    isApplyingRemotePull = false;
  }

  return result;
}

/**
 * Full Push: Pushes all local non-user tables for the current store (used for initial migration/manual sync).
 */
export async function pushAllLocalToMysql() {
  const session = getStoreSession();
  if (!session?.token || !session?.store?.id) {
    throw new Error('Please login to a Store account first.');
  }
  const storeId = session.store.id;

  const data = {};
  for (const tableName of ALL_TABLES) {
    if (tableName === 'users') continue;
    const rows = await db[tableName].toArray();
    if (tableName === 'settings') {
      data[tableName] = rows.filter(
        (r) =>
          !['lastMysqlSyncAt', 'lastMysqlSyncStatus', 'pendingMysqlSync', 'mysqlApiBaseUrl', 'mysqlEnabled', 'mysqlAutoSync'].includes(r.key)
      );
    } else {
      data[tableName] = rows;
    }
  }

  const result = await rawApiFetch(session.apiBaseUrl, 'sync.php?action=push', {
    token: session.token,
    method: 'POST',
    keepalive: true,
    body: { data, tombstones: getTombstones(storeId) },
  });

  clearDirtyKeys(storeId);
  clearTombstones(storeId);

  isApplyingRemotePull = true;
  try {
    await saveSettingsBulk({
      lastMysqlSyncAt: new Date().toISOString(),
      lastMysqlSyncStatus: `Full Push ↑ (${result.upserted} rows)`,
      pendingMysqlSync: false,
    });
  } finally {
    isApplyingRemotePull = false;
  }

  return result;
}

/**
 * Delta Pull: Fetches ONLY rows updated since `lastSince` + tombstones from MySQL for the current store.
 */
export async function pullDeltaFromMysql({ fullPull = false } = {}) {
  const session = getStoreSession();
  if (!session?.token || !session?.store?.id) return null;

  const storeId = session.store.id;
  const since = fullPull ? 0 : getLastSince(storeId);

  const result = await rawApiFetch(session.apiBaseUrl, `sync.php?action=pull&since=${since}`, {
    token: session.token,
    method: 'GET',
  });

  let resetApplied = false;
  isApplyingRemotePull = true;
  try {
    if (result.store) {
      resetApplied = await applyRemoteDataResetIfNeeded(result.store, storeId);
    }
  } finally {
    isApplyingRemotePull = false;
  }

  if (resetApplied && !fullPull) {
    // Re-pull fresh from since=0 (e.g. to get zeroed variants after a Super Admin stock reset)
    return pullDeltaFromMysql({ fullPull: true });
  }

  const remoteData = result.data || {};
  const remoteTombs = Array.isArray(result.tombstones) ? result.tombstones : [];
  const pendingDirty = getDirtyKeys(storeId);
  const tableHandles = ALL_TABLES.map((t) => db[t]);

  let totalMerged = 0;
  isApplyingRemotePull = true;

  try {
    await db.transaction('rw', tableHandles, async () => {
      for (const tableName of ALL_TABLES) {
        const remoteRows = Array.isArray(remoteData[tableName]) ? remoteData[tableName] : [];
        if (remoteRows.length === 0) continue;

        const pk = tableName === 'settings' ? 'key' : 'id';
        const toPut = [];

        for (const rRow of remoteRows) {
          const idStr = String(rRow[pk] ?? '');
          if (!idStr) continue;

          if (
            tableName === 'settings' &&
            ['lastMysqlSyncAt', 'lastMysqlSyncStatus', 'pendingMysqlSync', 'mysqlApiBaseUrl', 'mysqlEnabled', 'mysqlAutoSync'].includes(idStr)
          ) {
            continue;
          }

          // Never overwrite unsaved local dirty edits
          if (pendingDirty.some((d) => d.table === tableName && d.id === idStr)) {
            continue;
          }

          if (tableName === 'users') {
            // Preserve local passwordVerifier when pulling user metadata from server
            const existingUser = await db.users.get(idStr);
            toPut.push(
              existingUser?.passwordVerifier
                ? { ...rRow, passwordVerifier: existingUser.passwordVerifier }
                : rRow
            );
          } else {
            toPut.push(rRow);
          }
        }

        if (toPut.length > 0) {
          await db[tableName].bulkPut(toPut);
          totalMerged += toPut.length;
        }
      }

      // Apply server-side deletions from other devices in the same store
      for (const tomb of remoteTombs) {
        if (!ALL_TABLES.includes(tomb.table) || tomb.table === 'settings') continue;
        await db[tomb.table].delete(tomb.id);
      }

      // Update local store subscription & Super Admin backup config snapshot
      if (result.store) {
        saveStoreSession({ ...session, store: result.store });
        await applyStoreBackupConfigToLocalSettings(result.store, false);
      }

      await saveSettingsBulk({
        lastMysqlSyncAt: new Date().toISOString(),
        lastMysqlSyncStatus:
          totalMerged > 0
            ? `Real-Time Synced ↓ (${totalMerged} update(s))`
            : 'Real-Time Synced (Up to date)',
        pendingMysqlSync: false,
      });
    });

    if (result.serverTime) {
      setLastSince(result.serverTime, storeId);
    }
  } finally {
    isApplyingRemotePull = false;
  }

  return { ...result, totalRestored: totalMerged };
}

export async function syncWithMysql({ forcePull = true, fullPull = false } = {}) {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const session = getStoreSession();
    if (!session?.token || !session?.store?.id) return null;
    if (!navigator.onLine) return { queued: true };

    await pushDeltaToMysql();
    if (forcePull) {
      return pullDeltaFromMysql({ fullPull });
    }
    return { ok: true };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

export function scheduleMysqlAutoPush(onSynced) {
  if (isApplyingRemotePull) return;
  if (debounceTimer) clearTimeout(debounceTimer);

  debounceTimer = setTimeout(async () => {
    try {
      const settings = await getAllSettings();
      const session = getStoreSession();
      if (!session?.token || !settings.mysqlAutoSync) return;
      if (!navigator.onLine) {
        isApplyingRemotePull = true;
        try {
          await setSetting('pendingMysqlSync', true);
          await setSetting('lastMysqlSyncStatus', 'Queued (waiting for internet)');
        } finally {
          isApplyingRemotePull = false;
        }
        return;
      }
      const res = await pushDeltaToMysql();
      onSynced?.(res);
    } catch (err) {
      if (err.code === 'SUBSCRIPTION_INACTIVE') return;
      isApplyingRemotePull = true;
      try {
        await setSetting('pendingMysqlSync', true);
        await setSetting('lastMysqlSyncStatus', `Sync Retry Pending (${err.message})`);
      } finally {
        isApplyingRemotePull = false;
      }
    }
  }, 250);
}

export function registerMysqlAutoSyncHooks(onSynced) {
  if (hooksRegistered) return;
  hooksRegistered = true;

  for (const tableName of ALL_TABLES) {
    if (tableName === 'settings') continue;

    db[tableName].hook('creating', function (primKey) {
      if (!isApplyingRemotePull) {
        this.onsuccess = (key) => {
          addDirtyKey(tableName, key ?? primKey);
          scheduleMysqlAutoPush(onSynced);
        };
      }
    });

    db[tableName].hook('updating', function (_mods, primKey) {
      if (!isApplyingRemotePull) {
        this.onsuccess = () => {
          addDirtyKey(tableName, primKey);
          scheduleMysqlAutoPush(onSynced);
        };
      }
    });

    db[tableName].hook('deleting', function (primKey) {
      if (!isApplyingRemotePull) {
        addTombstone(tableName, primKey);
        this.onsuccess = () => scheduleMysqlAutoPush(onSynced);
      }
    });
  }
}

export async function runStartupMysqlSync() {
  const session = getStoreSession();
  if (!session?.token) return null;
  if (!navigator.onLine) return { queued: true };
  return syncWithMysql({ forcePull: true });
}

// ============================================================
// SUPER ADMIN API HELPERS (Zero access to store business data)
// ============================================================

export async function superAdminLogin({ username, password, apiBaseUrl }) {
  const base = normalizeApiBase(apiBaseUrl);
  const res = await rawApiFetch(base, 'auth.php?action=super_login', {
    method: 'POST',
    body: { username: username.trim(), password },
  });
  saveSuperAdminSession({
    token: res.token,
    superAdmin: res.superAdmin,
    apiBaseUrl: base,
  });
  return res;
}

export async function superAdminListStores() {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'superadmin.php?action=list_stores', {
    token: sa.token,
    method: 'GET',
  });
}

export async function superAdminCreateStore(payload) {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'superadmin.php?action=create_store', {
    token: sa.token,
    method: 'POST',
    body: payload,
  });
}

export async function superAdminUpdateSubscription(payload) {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'superadmin.php?action=update_subscription', {
    token: sa.token,
    method: 'POST',
    body: payload,
  });
}

export async function superAdminResetStorePassword(payload) {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'superadmin.php?action=reset_store_password', {
    token: sa.token,
    method: 'POST',
    body: payload,
  });
}

export async function superAdminChangePassword(payload) {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'auth.php?action=super_change_password', {
    token: sa.token,
    method: 'POST',
    body: payload,
  });
}

export async function superAdminUpdateStoreBackupConfig(payload) {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'superadmin.php?action=update_store_backup_config', {
    token: sa.token,
    method: 'POST',
    body: payload,
  });
}

export async function superAdminDeleteStore(payload) {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'superadmin.php?action=delete_store', {
    token: sa.token,
    method: 'POST',
    body: payload,
  });
}

export async function superAdminResetStoreData(payload) {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'superadmin.php?action=reset_store_data', {
    token: sa.token,
    method: 'POST',
    body: payload,
  });
}

export async function superAdminBulkUpdateStores(payload) {
  const sa = getSuperAdminSession();
  if (!sa?.token) throw new Error('Super Admin not authenticated.');
  return rawApiFetch(sa.apiBaseUrl, 'superadmin.php?action=bulk_update_stores', {
    token: sa.token,
    method: 'POST',
    body: payload,
  });
}
