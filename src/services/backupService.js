import { ALL_TABLES, DB_SCHEMA_VERSION, db, getAllSettings, setSetting } from '../db/db';
import { downloadTextFile, getBackupTimestamp, getTodayDateStr } from '../utils/formatters';

function fallbackHash(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'fnv_' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export async function computeChecksum(dataObj) {
  const json = JSON.stringify(dataObj);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(json);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return fallbackHash(json);
}

export async function createBackupPayload() {
  const data = {};
  const counts = {};

  for (const tableName of ALL_TABLES) {
    const rows = await db[tableName].toArray();
    data[tableName] = rows;
    counts[tableName] = rows.length;
  }

  const checksum = await computeChecksum(data);

  return {
    app: 'OmniPOS',
    schemaVersion: DB_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    counts,
    checksum,
    data,
  };
}

export async function exportBackupToFile() {
  const payload = await createBackupPayload();
  const filename = `POS_Full_Backup_${getBackupTimestamp()}.json`;
  const json = JSON.stringify(payload, null, 2);
  downloadTextFile(filename, json, 'application/json');
  return { filename, payload, sizeBytes: json.length };
}

export async function parseAndValidateBackup(rawInput) {
  let payload;
  try {
    payload = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
  } catch (err) {
    return { valid: false, error: 'Invalid JSON file format.' };
  }

  if (!payload || payload.app !== 'OmniPOS' || typeof payload.data !== 'object' || !payload.data) {
    return { valid: false, error: 'Not a valid OmniPOS backup file (missing app header or data).' };
  }

  if (typeof payload.schemaVersion !== 'number' || payload.schemaVersion > DB_SCHEMA_VERSION) {
    return {
      valid: false,
      error: `Unsupported schema version (${payload.schemaVersion}). Current app supports <= v${DB_SCHEMA_VERSION}.`,
    };
  }

  for (const tableName of ALL_TABLES) {
    if (payload.data[tableName] && !Array.isArray(payload.data[tableName])) {
      return { valid: false, error: `Corrupted table structure for "${tableName}".` };
    }
  }

  // Verify checksum if present
  if (payload.checksum) {
    const expected = await computeChecksum(payload.data);
    // Only reject if both used SHA-256 (64 hex chars) or same fallback prefix
    const sameAlgo =
      (payload.checksum.length === 64 && expected.length === 64) ||
      (payload.checksum.startsWith('fnv_') && expected.startsWith('fnv_'));
    if (sameAlgo && payload.checksum !== expected) {
      return {
        valid: false,
        error: 'Backup checksum mismatch! File may have been altered or corrupted.',
      };
    }
  }

  const summary = {
    exportedAt: payload.exportedAt || 'Unknown',
    schemaVersion: payload.schemaVersion,
    products: (payload.data.products || []).length,
    variants: (payload.data.variants || []).length,
    sales: (payload.data.sales || []).length,
    customers: (payload.data.customers || []).length,
    suppliers: (payload.data.suppliers || []).length,
    purchases: (payload.data.purchases || []).length,
    batches: (payload.data.batches || []).length,
    serials: (payload.data.serials || []).length,
    khataLedger: (payload.data.khataLedger || []).length,
    totalRecords: ALL_TABLES.reduce((acc, t) => acc + (payload.data[t] || []).length, 0),
  };

  return { valid: true, payload, summary };
}

/**
 * Restore validated backup payload into IndexedDB.
 * mode: 'replace' | 'merge'
 */
export async function restoreBackup(payload, mode = 'replace') {
  const tableHandles = ALL_TABLES.map((t) => db[t]);
  let addedCount = 0;
  let skippedCount = 0;

  await db.transaction('rw', tableHandles, async () => {
    if (mode === 'replace') {
      for (const tableName of ALL_TABLES) {
        await db[tableName].clear();
        const rows = payload.data[tableName] || [];
        if (rows.length > 0) {
          await db[tableName].bulkPut(rows);
          addedCount += rows.length;
        }
      }
    } else {
      // Merge / Skip Duplicates
      for (const tableName of ALL_TABLES) {
        const rows = payload.data[tableName] || [];
        if (rows.length === 0) continue;
        const pk = tableName === 'settings' ? 'key' : 'id';
        const existingKeys = new Set(await db[tableName].toCollection().primaryKeys());
        const toInsert = [];
        for (const row of rows) {
          if (existingKeys.has(row[pk])) {
            skippedCount += 1;
          } else {
            toInsert.push(row);
            addedCount += 1;
          }
        }
        if (toInsert.length > 0) {
          await db[tableName].bulkPut(toInsert);
        }
      }
    }
  });

  return { addedCount, skippedCount, mode };
}

/**
 * Runs daily local automatic download if enabled and not yet executed today.
 */
export async function checkAndRunDailyLocalBackup(isStartup = false) {
  const settings = await getAllSettings();
  if (!settings.dailyLocalBackupEnabled) return null;

  const today = getTodayDateStr();
  if (settings.lastLocalBackupDate === today) return null;

  // On startup, run immediately if not done today; on timer tick, wait until configured closing time
  if (!isStartup && settings.dailyLocalBackupTime) {
    const now = new Date();
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (currentHHMM < settings.dailyLocalBackupTime) {
      return null;
    }
  }

  const result = await exportBackupToFile();
  await setSetting('lastLocalBackupDate', today);
  return result;
}
