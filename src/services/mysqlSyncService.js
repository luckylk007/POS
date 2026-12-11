import { ALL_TABLES, db, getAllSettings, saveSettingsBulk, setSetting } from '../db/db';

const TOMBSTONE_STORAGE_KEY = 'omnipos_mysql_tombstones';
const DEVICE_CREDS_KEY = 'omnipos_mysql_device_creds';

let isApplyingRemotePull = false;
let hooksRegistered = false;
let debounceTimer = null;

function normalizeApiBase(rawUrl) {
  const fallback = typeof window !== 'undefined' ? `${window.location.origin}/api` : '/api';
  const clean = (rawUrl || fallback).trim().replace(/\/+$/, '');
  return clean;
}

export function saveDeviceMysqlCreds(apiBaseUrl, apiKey, autoSync = false) {
  try {
    localStorage.setItem(
      DEVICE_CREDS_KEY,
      JSON.stringify({ apiBaseUrl, apiKey, autoSync })
    );
  } catch {
    // ignore
  }
}

export function getDeviceMysqlCreds() {
  try {
    const raw = localStorage.getItem(DEVICE_CREDS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getTombstones() {
  try {
    const raw = localStorage.getItem(TOMBSTONE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function addTombstone(table, id) {
  if (!table || id === undefined || id === null || table === 'settings') return;
  try {
    const list = getTombstones();
    if (!list.some((x) => x.table === table && x.id === id)) {
      list.push({ table, id: String(id) });
      localStorage.setItem(TOMBSTONE_STORAGE_KEY, JSON.stringify(list.slice(-500)));
    }
  } catch {
    // ignore
  }
}

function clearTombstones() {
  localStorage.removeItem(TOMBSTONE_STORAGE_KEY);
}

async function apiRequest(apiBaseUrl, apiKey, endpoint, options = {}) {
  const base = normalizeApiBase(apiBaseUrl);
  const key = (apiKey || '').trim();
  if (!key) {
    throw new Error('Enter your Hostinger Sync API Key first.');
  }

  const res = await fetch(`${base}/${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': key,
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Unexpected server response (${res.status}). Check API URL (${base}).`);
  }

  if (!res.ok || !json.ok) {
    throw new Error(json?.error || `HTTP ${res.status}`);
  }
  return json;
}

export async function testMysqlConnection(apiBaseUrl, apiKey) {
  return apiRequest(apiBaseUrl, apiKey, 'health.php', { method: 'GET' });
}

export async function pushToMysql({
  apiBaseUrl,
  apiKey,
  mode = 'merge', // 'merge' | 'replace'
} = {}) {
  const settings = await getAllSettings();
  const base = apiBaseUrl || settings.mysqlApiBaseUrl;
  const key = apiKey || settings.mysqlApiKey;

  if (!navigator.onLine) {
    await setSetting('pendingMysqlSync', true);
    await setSetting('lastMysqlSyncStatus', 'Queued (offline)');
    return { queued: true };
  }

  const data = {};
  for (const tableName of ALL_TABLES) {
    const rows = await db[tableName].toArray();
    if (tableName === 'settings') {
      // Do not push transient sync status fields that differ per device
      data[tableName] = rows.filter(
        (r) =>
          !['lastMysqlSyncAt', 'lastMysqlSyncStatus', 'pendingMysqlSync'].includes(r.key)
      );
    } else {
      data[tableName] = rows;
    }
  }

  const tombstones = mode === 'merge' ? getTombstones() : [];

  const result = await apiRequest(base, key, 'sync.php?action=push', {
    method: 'POST',
    body: JSON.stringify({ mode, data, tombstones }),
  });

  clearTombstones();

  isApplyingRemotePull = true;
  try {
    await saveSettingsBulk({
      lastMysqlSyncAt: new Date().toISOString(),
      lastMysqlSyncStatus: `Synced ↑ (${result.upserted} rows${result.deleted ? `, ${result.deleted} removed` : ''})`,
      pendingMysqlSync: false,
    });
  } finally {
    isApplyingRemotePull = false;
  }

  return result;
}

export async function pullFromMysql({
  apiBaseUrl,
  apiKey,
  mode = 'replace', // 'replace' | 'merge'
} = {}) {
  const settings = await getAllSettings();
  const base = apiBaseUrl || settings.mysqlApiBaseUrl;
  const key = apiKey || settings.mysqlApiKey;

  const result = await apiRequest(base, key, 'sync.php?action=pull', { method: 'GET' });
  const remoteData = result.data || {};
  const tableHandles = ALL_TABLES.map((t) => db[t]);

  let totalRestored = 0;
  isApplyingRemotePull = true;

  try {
    await db.transaction('rw', tableHandles, async () => {
      for (const tableName of ALL_TABLES) {
        const rows = Array.isArray(remoteData[tableName]) ? remoteData[tableName] : [];
        if (mode === 'replace') {
          await db[tableName].clear();
          if (rows.length > 0) {
            await db[tableName].bulkPut(rows);
            totalRestored += rows.length;
          }
        } else {
          if (rows.length > 0) {
            await db[tableName].bulkPut(rows);
            totalRestored += rows.length;
          }
        }
      }

      // Preserve this device's active MySQL connection credentials
      await saveSettingsBulk({
        mysqlEnabled: true,
        mysqlApiBaseUrl: normalizeApiBase(base),
        mysqlApiKey: (key || '').trim(),
        mysqlAutoSync: Boolean(settings.mysqlAutoSync ?? true),
        lastMysqlSyncAt: new Date().toISOString(),
        lastMysqlSyncStatus: `Pulled ↓ (${totalRestored} rows from MySQL)`,
        pendingMysqlSync: false,
      });
    });
    clearTombstones();
  } finally {
    isApplyingRemotePull = false;
  }

  return { ...result, totalRestored };
}

export function scheduleMysqlAutoPush(onSynced) {
  if (isApplyingRemotePull) return;
  if (debounceTimer) clearTimeout(debounceTimer);

  debounceTimer = setTimeout(async () => {
    try {
      const settings = await getAllSettings();
      if (!settings.mysqlEnabled || !settings.mysqlAutoSync || !settings.mysqlApiKey) {
        return;
      }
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
      const res = await pushToMysql({ mode: 'merge' });
      onSynced?.(res);
    } catch (err) {
      isApplyingRemotePull = true;
      try {
        await setSetting('pendingMysqlSync', true);
        await setSetting('lastMysqlSyncStatus', `Queued (${err.message})`);
      } finally {
        isApplyingRemotePull = false;
      }
    }
  }, 2000);
}

/**
 * Registers Dexie hooks once to auto-sync changes to Hostinger MySQL in the background.
 */
export function registerMysqlAutoSyncHooks(onSynced) {
  if (hooksRegistered) return;
  hooksRegistered = true;

  for (const tableName of ALL_TABLES) {
    if (tableName === 'settings') continue;

    db[tableName].hook('creating', function () {
      if (!isApplyingRemotePull) {
        this.onsuccess = () => scheduleMysqlAutoPush(onSynced);
      }
    });

    db[tableName].hook('updating', function () {
      if (!isApplyingRemotePull) {
        this.onsuccess = () => scheduleMysqlAutoPush(onSynced);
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
  const settings = await getAllSettings();
  if (!settings.mysqlEnabled || !settings.mysqlAutoSync || !settings.mysqlApiKey) {
    return null;
  }
  if (!navigator.onLine) {
    return { queued: true };
  }
  return pushToMysql({ mode: 'merge' });
}
