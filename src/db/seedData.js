import { db, DEFAULT_SETTINGS, saveSettingsBulk } from './db';

/**
 * Initializes clean store settings on a fresh database (zero dummy stores, products, sales, or users).
 */
export async function initializeDatabase() {
  const settingsCount = await db.settings.count();

  if (settingsCount === 0) {
    await saveSettingsBulk({
      ...DEFAULT_SETTINGS,
    });
  }

  const finalUsers = await db.users.count();
  return { needsSetup: finalUsers === 0 };
}
