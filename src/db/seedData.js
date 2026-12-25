import { db, DEFAULT_SETTINGS, saveSettingsBulk } from './db';
import { hashLocalVerifier } from '../utils/passwordHash';

/**
 * Initializes clean store defaults on a fresh database (zero dummy products/sales/customers)
 * and creates the default local admin verifier without storing plaintext passwords.
 */
export async function initializeDatabase() {
  const settingsCount = await db.settings.count();
  const userCount = await db.users.count();

  if (settingsCount === 0) {
    await saveSettingsBulk({
      ...DEFAULT_SETTINGS,
      storeName: 'LC digital solutions',
      setupCompleted: true,
    });
  }

  const resetFlag = localStorage.getItem('omnipos_factory_reset');
  if (userCount === 0 && !resetFlag) {
    const verifier = await hashLocalVerifier('usr_lc_admin', '12312345');
    await db.users.put({
      id: 'usr_lc_admin',
      name: 'LC digital solutions',
      role: 'admin',
      passwordVerifier: verifier,
      isActive: true,
      createdAt: new Date().toISOString(),
    });
  }

  const finalUsers = await db.users.count();
  return { needsSetup: finalUsers === 0 };
}
