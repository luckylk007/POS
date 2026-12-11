import { db, DEFAULT_SETTINGS, saveSettingsBulk } from './db';

/**
 * Ensures default settings exist on a fresh database without inserting any dummy/demo records.
 * Returns { needsSetup: true } when no staff/admin user has been configured yet.
 */
export async function initializeDatabase() {
  const settingsCount = await db.settings.count();
  if (settingsCount === 0) {
    await saveSettingsBulk(DEFAULT_SETTINGS);
  }
  const userCount = await db.users.count();
  return { needsSetup: userCount === 0 };
}
