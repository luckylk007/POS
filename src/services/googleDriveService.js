import { getAllSettings, setSetting } from '../db/db';
import { getBackupTimestamp } from '../utils/formatters';
import { createBackupPayload, parseAndValidateBackup } from './backupService';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const BACKUP_FOLDER_NAME = 'POS_Auto_Backups';
const SESSION_TOKEN_KEY = 'omnipos_gdrive_token';

let tokenClient = null;
let cachedClientId = null;

function getStoredToken() {
  try {
    const raw = sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.expiresAt && Date.now() < parsed.expiresAt - 60_000) {
      return parsed.accessToken;
    }
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    return null;
  } catch {
    return null;
  }
}

function storeToken(accessToken, expiresInSeconds = 3500) {
  try {
    sessionStorage.setItem(
      SESSION_TOKEN_KEY,
      JSON.stringify({
        accessToken,
        expiresAt: Date.now() + expiresInSeconds * 1000,
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function clearDriveSession() {
  sessionStorage.removeItem(SESSION_TOKEN_KEY);
}

export function getActiveDriveToken() {
  return getStoredToken();
}

export async function ensureGsiLoaded() {
  if (window.google?.accounts?.oauth2) return true;
  if (!navigator.onLine) {
    throw new Error('Offline: Google Identity Services requires an internet connection.');
  }
  await new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
    if (existing) {
      const check = setInterval(() => {
        if (window.google?.accounts?.oauth2) {
          clearInterval(check);
          resolve();
        }
      }, 150);
      setTimeout(() => {
        clearInterval(check);
        if (!window.google?.accounts?.oauth2) {
          reject(new Error('Google Sign-In script failed to load.'));
        }
      }, 8000);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Sign-In script.'));
    document.head.appendChild(script);
  });
  return true;
}

export async function requestDriveAccessToken(clientId, promptMode = '') {
  if (!clientId || !clientId.trim()) {
    throw new Error('Please enter your Google OAuth Client ID first.');
  }
  await ensureGsiLoaded();

  return new Promise((resolve, reject) => {
    try {
      if (!tokenClient || cachedClientId !== clientId.trim()) {
        cachedClientId = clientId.trim();
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: cachedClientId,
          scope: DRIVE_SCOPE,
          callback: () => {},
        });
      }

      tokenClient.callback = (response) => {
        if (response.error) {
          reject(new Error(response.error_description || response.error || 'Google Sign-In failed.'));
          return;
        }
        storeToken(response.access_token, Number(response.expires_in || 3500));
        resolve(response.access_token);
      };

      tokenClient.error_callback = (err) => {
        reject(new Error(err?.message || 'Google OAuth popup was closed or blocked.'));
      };

      tokenClient.requestAccessToken({ prompt: promptMode });
    } catch (e) {
      reject(e);
    }
  });
}

async function driveFetch(url, accessToken, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) {
    clearDriveSession();
    throw new Error('Google Drive session expired. Please reconnect Google Drive.');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive API error (${res.status}): ${errText}`);
  }
  return res;
}

export async function findOrCreateBackupFolder(accessToken) {
  const q = encodeURIComponent(
    `name = '${BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`,
    accessToken
  );
  const data = await res.json();
  if (data.files && data.files.length > 0) {
    return data.files[0].id;
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = await createRes.json();
  return created.id;
}

export async function listDriveBackups(accessToken) {
  const folderId = await findOrCreateBackupFolder(accessToken);
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime desc&pageSize=50&fields=files(id,name,createdTime,size)`,
    accessToken
  );
  const data = await res.json();
  return data.files || [];
}

export async function pruneOldDriveBackups(accessToken, keepCount = 15) {
  const files = await listDriveBackups(accessToken);
  if (files.length <= keepCount) return 0;
  const toDelete = files.slice(keepCount);
  let deleted = 0;
  for (const file of toDelete) {
    await driveFetch(`https://www.googleapis.com/drive/v3/files/${file.id}`, accessToken, {
      method: 'DELETE',
    });
    deleted += 1;
  }
  return deleted;
}

export async function uploadBackupToDrive(accessToken, keepCount = 15) {
  const folderId = await findOrCreateBackupFolder(accessToken);
  const payload = await createBackupPayload();
  const fileName = `POS_Full_Backup_${getBackupTimestamp()}.json`;
  const jsonContent = JSON.stringify(payload);

  const boundary = '-------omnipos_multipart_' + Date.now().toString(36);
  const metadata = JSON.stringify({
    name: fileName,
    parents: [folderId],
    mimeType: 'application/json',
  });

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${jsonContent}\r\n` +
    `--${boundary}--`;

  const uploadRes = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime,size',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  const uploadedFile = await uploadRes.json();
  const prunedCount = await pruneOldDriveBackups(accessToken, keepCount);

  await setSetting('lastDriveBackupAt', new Date().toISOString());
  await setSetting('lastDriveBackupStatus', `Success: ${uploadedFile.name}`);
  await setSetting('pendingDriveBackup', false);

  return { file: uploadedFile, prunedCount, payload };
}

export async function downloadDriveBackup(accessToken, fileId) {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    accessToken
  );
  const text = await res.text();
  return parseAndValidateBackup(text);
}

/**
 * Daily Auto-Backup to Google Drive:
 * Runs once every 24 hours if enabled. Queues when offline and retries when online.
 */
export async function checkAndRunDailyDriveBackup() {
  const settings = await getAllSettings();
  if (!settings.googleDriveAutoBackupEnabled || !settings.googleClientId) {
    return null;
  }

  const lastAt = settings.lastDriveBackupAt ? new Date(settings.lastDriveBackupAt).getTime() : 0;
  const due = settings.pendingDriveBackup || !lastAt || Date.now() - lastAt >= 24 * 60 * 60 * 1000;
  if (!due) return null;

  if (!navigator.onLine) {
    await setSetting('pendingDriveBackup', true);
    await setSetting('lastDriveBackupStatus', 'Queued (waiting for internet connection)');
    return { queued: true };
  }

  const token = getStoredToken();
  if (!token) {
    // Cannot open popup silently in background without user gesture; mark pending so user/reconnect triggers it
    await setSetting('pendingDriveBackup', true);
    await setSetting('lastDriveBackupStatus', 'Queued (Google Drive session needs reconnect)');
    return { queued: true, needsAuth: true };
  }

  try {
    const keepCount = Number(settings.googleDriveAutoPruneCount || 15);
    const res = await uploadBackupToDrive(token, keepCount);
    return { uploaded: true, ...res };
  } catch (err) {
    await setSetting('pendingDriveBackup', true);
    await setSetting('lastDriveBackupStatus', `Queued (${err.message})`);
    return { queued: true, error: err.message };
  }
}
