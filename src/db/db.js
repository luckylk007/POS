import Dexie from 'dexie';

export const DB_NAME = 'OmniPOS_DB';
export const DB_SCHEMA_VERSION = 1;

export const db = new Dexie(DB_NAME);

db.version(DB_SCHEMA_VERSION).stores({
  products: 'id, name, *categories, brand, hsnCode, isActive, createdAt',
  variants: 'id, productId, variantName, sku, barcode, *extraBarcodes, stock',
  batches: 'id, productId, variantId, batchNumber, expiryDate, quantity, purchaseId',
  serials: 'id, productId, variantId, serialNumber, status, purchaseId, saleId',
  sales: 'id, invoiceNumber, createdAt, customerId, customerPhone, status, cashierId',
  saleReturns: 'id, returnNumber, saleId, invoiceNumber, customerId, createdAt',
  heldCarts: 'id, label, customerId, createdAt',
  purchases: 'id, poNumber, supplierId, status, createdAt',
  stockAdjustments: 'id, productId, variantId, reasonCode, createdAt',
  customers: 'id, name, phone, priceTier, createdAt',
  suppliers: 'id, name, phone, createdAt',
  khataLedger: 'id, partyType, partyId, type, createdAt',
  eodRegisters: 'id, date, status',
  users: 'id, role, isActive',
  settings: 'key',
});

export const ALL_TABLES = [
  'products',
  'variants',
  'batches',
  'serials',
  'sales',
  'saleReturns',
  'heldCarts',
  'purchases',
  'stockAdjustments',
  'customers',
  'suppliers',
  'khataLedger',
  'eodRegisters',
  'users',
  'settings',
];

export function generateId(prefix = '') {
  const uuid =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${uuid}` : uuid;
}

export function getOrCreateTerminalCode() {
  if (typeof localStorage === 'undefined') return 'T1';
  let code = localStorage.getItem('omnipos_terminal_code');
  if (!code) {
    code = 'T' + Math.random().toString(36).slice(2, 5).toUpperCase();
    localStorage.setItem('omnipos_terminal_code', code);
  }
  return code;
}

export function setTerminalCode(code) {
  const clean = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  if (clean && typeof localStorage !== 'undefined') {
    localStorage.setItem('omnipos_terminal_code', clean);
  }
  return clean || getOrCreateTerminalCode();
}

export const DEFAULT_SETTINGS = {
  storeName: 'LC digital solutions',
  storeTagline: '',
  storeAddress: '',
  storePhone: '',
  storeGstin: '',
  currencySymbol: '₹',
  invoicePrefix: 'INV',
  poPrefix: 'PO',
  returnPrefix: 'RET',
  cashierMaxDiscountPercent: 10,
  deadStockDays: 30,
  defaultPrintFormat: 'thermal80', // 'thermal58' | 'thermal80' | 'a4'
  dailyLocalBackupEnabled: false,
  dailyLocalBackupTime: '21:00',
  lastLocalBackupDate: '',
  googleClientId: '',
  googleDriveAutoBackupEnabled: false,
  googleDriveAutoPruneCount: 15,
  lastDriveBackupAt: '',
  lastDriveBackupStatus: '',
  pendingDriveBackup: false,
  mysqlEnabled: false,
  mysqlApiBaseUrl: typeof window !== 'undefined' ? `${window.location.origin}/api` : '/api',
  mysqlApiKey: '',
  mysqlAutoSync: false,
  lastMysqlSyncAt: '',
  lastMysqlSyncStatus: '',
  pendingMysqlSync: false,
};

export async function clearAllDatabaseData() {
  const tableHandles = ALL_TABLES.map((t) => db[t]);
  await db.transaction('rw', tableHandles, async () => {
    for (const tableName of ALL_TABLES) {
      await db[tableName].clear();
    }
  });
}

export async function getSetting(key, fallback = undefined) {
  const row = await db.settings.get(key);
  if (row !== undefined) return row.value;
  return fallback !== undefined ? fallback : DEFAULT_SETTINGS[key];
}

export async function setSetting(key, value) {
  await db.settings.put({ key, value });
}

export async function getAllSettings() {
  const rows = await db.settings.toArray();
  const map = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export async function saveSettingsBulk(obj) {
  const entries = Object.entries(obj).map(([key, value]) => ({ key, value }));
  await db.settings.bulkPut(entries);
}
