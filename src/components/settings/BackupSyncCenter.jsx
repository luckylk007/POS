import React, { useEffect, useState } from 'react';
import {
  Cloud,
  CloudUpload,
  Download,
  HelpCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
  Clock,
  CheckCircle2,
  AlertCircle,
  Database,
  Server,
} from 'lucide-react';
import { saveSettingsBulk, setSetting } from '../../db/db';
import { useApp } from '../../context/AppContext';
import {
  exportBackupToFile,
  parseAndValidateBackup,
  restoreBackup,
} from '../../services/backupService';
import {
  clearDriveSession,
  downloadDriveBackup,
  getActiveDriveToken,
  listDriveBackups,
  requestDriveAccessToken,
  uploadBackupToDrive,
} from '../../services/googleDriveService';
import {
  pullFromMysql,
  pushToMysql,
  saveDeviceMysqlCreds,
  testMysqlConnection,
} from '../../services/mysqlSyncService';
import { formatDateTime, getTodayDateStr } from '../../utils/formatters';

export default function BackupSyncCenter() {
  const { settings, isOnline, addToast } = useApp();

  const [restorePreview, setRestorePreview] = useState(null);
  const [restoreSourceLabel, setRestoreSourceLabel] = useState('');
  const [restoring, setRestoring] = useState(false);

  const [clientIdDraft, setClientIdDraft] = useState(settings.googleClientId || '');
  const [driveToken, setDriveToken] = useState(getActiveDriveToken());
  const [driveFiles, setDriveFiles] = useState([]);
  const [driveBusy, setDriveBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const [mysqlUrlDraft, setMysqlUrlDraft] = useState(
    settings.mysqlApiBaseUrl || `${window.location.origin}/api`
  );
  const [mysqlKeyDraft, setMysqlKeyDraft] = useState(settings.mysqlApiKey || '');
  const [mysqlBusy, setMysqlBusy] = useState(false);
  const [mysqlHelpOpen, setMysqlHelpOpen] = useState(false);

  useEffect(() => {
    setMysqlUrlDraft(settings.mysqlApiBaseUrl || `${window.location.origin}/api`);
    setMysqlKeyDraft(settings.mysqlApiKey || '');
  }, [settings.mysqlApiBaseUrl, settings.mysqlApiKey]);

  useEffect(() => {
    setClientIdDraft(settings.googleClientId || '');
  }, [settings.googleClientId]);

  const handleManualExport = async () => {
    try {
      const res = await exportBackupToFile();
      await setSetting('lastLocalBackupDate', getTodayDateStr());
      addToast(`Exported full backup: ${res.filename}`, 'success');
    } catch (err) {
      addToast(`Export failed: ${err.message}`, 'error');
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = await parseAndValidateBackup(text);
      if (!result.valid) {
        addToast(result.error, 'error');
        return;
      }
      setRestorePreview(result);
      setRestoreSourceLabel(file.name);
    } catch (err) {
      addToast(`Could not read file: ${err.message}`, 'error');
    }
    e.target.value = '';
  };

  const handleConfirmRestore = async (mode) => {
    if (!restorePreview?.payload) return;
    setRestoring(true);
    try {
      const stats = await restoreBackup(restorePreview.payload, mode);
      addToast(
        mode === 'replace'
          ? `Clean Restore completed! Restored ${stats.addedCount} records.`
          : `Merge completed! Added ${stats.addedCount} new records (${stats.skippedCount} duplicates skipped).`,
        'success',
        6000
      );
      setRestorePreview(null);
      setRestoreSourceLabel('');
    } catch (err) {
      addToast(`Restore failed: ${err.message}`, 'error');
    } finally {
      setRestoring(false);
    }
  };

  const refreshDriveFiles = async (token) => {
    if (!token) return;
    setDriveBusy(true);
    try {
      const files = await listDriveBackups(token);
      setDriveFiles(files);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleConnectDrive = async () => {
    const cleanId = clientIdDraft.trim();
    if (!cleanId) {
      addToast('Paste your free Google OAuth Client ID first.', 'warning');
      return;
    }
    await setSetting('googleClientId', cleanId);
    setDriveBusy(true);
    try {
      const token = await requestDriveAccessToken(cleanId, 'consent');
      setDriveToken(token);
      addToast('Connected to Google Drive!', 'success');
      const files = await listDriveBackups(token);
      setDriveFiles(files);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleBackupNowToDrive = async () => {
    let token = driveToken || getActiveDriveToken();
    if (!token) {
      await setSetting('googleClientId', clientIdDraft.trim());
      token = await requestDriveAccessToken(clientIdDraft.trim(), '');
      setDriveToken(token);
    }
    setDriveBusy(true);
    try {
      const keepCount = Number(settings.googleDriveAutoPruneCount || 15);
      const res = await uploadBackupToDrive(token, keepCount);
      addToast(
        `Uploaded ${res.file.name} to Google Drive${
          res.prunedCount > 0 ? ` (pruned ${res.prunedCount} old backup(s))` : ''
        }.`,
        'success',
        5000
      );
      await refreshDriveFiles(token);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleRestoreFromDrive = async (file) => {
    const token = driveToken || getActiveDriveToken();
    if (!token) return;
    setDriveBusy(true);
    try {
      const parsed = await downloadDriveBackup(token, file.id);
      if (!parsed.valid) {
        addToast(parsed.error, 'error');
        return;
      }
      setRestorePreview(parsed);
      setRestoreSourceLabel(`Google Drive: ${file.name}`);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setDriveBusy(false);
    }
  };

  const saveMysqlCreds = async (autoSyncVal = settings.mysqlAutoSync) => {
    await saveSettingsBulk({
      mysqlApiBaseUrl: mysqlUrlDraft.trim(),
      mysqlApiKey: mysqlKeyDraft.trim(),
      mysqlEnabled: Boolean(mysqlKeyDraft.trim()),
      mysqlAutoSync: Boolean(autoSyncVal),
    });
    saveDeviceMysqlCreds(mysqlUrlDraft.trim(), mysqlKeyDraft.trim(), Boolean(autoSyncVal));
  };

  const handleMysqlTest = async () => {
    await saveMysqlCreds();
    setMysqlBusy(true);
    try {
      const res = await testMysqlConnection(mysqlUrlDraft, mysqlKeyDraft);
      addToast(res.message, res.ok ? 'success' : 'warning', 5000);
    } catch (err) {
      addToast(err.message, 'error', 5000);
    } finally {
      setMysqlBusy(false);
    }
  };

  const handleMysqlPush = async (mode = 'merge') => {
    await saveMysqlCreds();
    setMysqlBusy(true);
    try {
      const res = await pushToMysql({
        apiBaseUrl: mysqlUrlDraft,
        apiKey: mysqlKeyDraft,
        mode,
      });
      if (res.queued) {
        addToast('Offline: sync queued until internet returns.', 'warning');
      } else {
        addToast(`Pushed ${res.upserted} row(s) to Hostinger MySQL!`, 'success');
      }
    } catch (err) {
      addToast(err.message, 'error', 5000);
    } finally {
      setMysqlBusy(false);
    }
  };

  const handleMysqlPull = async (mode = 'replace') => {
    if (
      mode === 'replace' &&
      !window.confirm('Pulling from Hostinger MySQL will replace local browser data with MySQL data. Continue?')
    ) {
      return;
    }
    await saveMysqlCreds();
    setMysqlBusy(true);
    try {
      const res = await pullFromMysql({
        apiBaseUrl: mysqlUrlDraft,
        apiKey: mysqlKeyDraft,
        mode,
      });
      addToast(`Pulled ${res.totalRestored} record(s) from Hostinger MySQL!`, 'success');
    } catch (err) {
      addToast(err.message, 'error', 5000);
    } finally {
      setMysqlBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 5: Hostinger MySQL Live Cloud Sync */}
      <div className="rounded-2xl border border-indigo-200 bg-white p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Database className="h-5 w-5 text-indigo-600" />
            <span>Hostinger MySQL Database Sync (PHP + MySQL)</span>
          </div>
          <button
            type="button"
            onClick={() => setMysqlHelpOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <HelpCircle className="h-4 w-4" /> Hostinger Setup Steps
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-6">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Hostinger API URL (points to <code>/api</code> folder)
            </label>
            <input
              type="text"
              value={mysqlUrlDraft}
              onChange={(e) => setMysqlUrlDraft(e.target.value)}
              onBlur={() => saveMysqlCreds()}
              placeholder="https://yourdomain.com/api"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Sync API Key (from <code>api/config.php</code>)
            </label>
            <input
              type="password"
              value={mysqlKeyDraft}
              onChange={(e) => setMysqlKeyDraft(e.target.value)}
              onBlur={() => saveMysqlCreds()}
              placeholder="Enter secret api_key"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="button"
              disabled={mysqlBusy || !isOnline}
              onClick={handleMysqlTest}
              className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Test DB
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3.5 text-xs">
          <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={Boolean(settings.mysqlAutoSync)}
              onChange={async (e) => {
                const checked = e.target.checked;
                await saveMysqlCreds(checked);
              }}
              className="h-4 w-4 rounded text-indigo-600"
            />
            <span>Auto-Sync every sale, stock & Khata change to MySQL</span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={mysqlBusy || !isOnline}
              onClick={() => handleMysqlPush('merge')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <CloudUpload className="h-4 w-4" /> Push Local → MySQL
            </button>
            <button
              type="button"
              disabled={mysqlBusy || !isOnline}
              onClick={() => handleMysqlPull('replace')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              <Server className="h-4 w-4 text-indigo-600" /> Pull MySQL → Device
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
          <span>
            Last MySQL Sync:{' '}
            <b className="text-slate-800">{formatDateTime(settings.lastMysqlSyncAt)}</b>
          </span>
          {settings.lastMysqlSyncStatus && (
            <span className="inline-flex items-center gap-1 text-slate-700">
              {settings.pendingMysqlSync ? (
                <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              )}
              {settings.lastMysqlSyncStatus}
            </span>
          )}
        </div>
      </div>

      {/* 1 & 2: Manual JSON Export & Disaster Recovery Restore */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Download className="h-5 w-5 text-indigo-600" />
            <span>1. Full JSON Export (Manual Backup)</span>
          </div>
          <p className="text-xs text-slate-600">
            Exports the entire IndexedDB database (products, variants, batches, serials, invoices,
            purchases, customers, suppliers, Khata ledgers, settings, and roles) with SHA-256 checksum
            verification.
          </p>
          <button
            type="button"
            onClick={handleManualExport}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <Download className="h-4 w-4" /> Download Full Backup (.json)
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Upload className="h-5 w-5 text-emerald-600" />
            <span>2. Full JSON Import / Disaster Recovery</span>
          </div>
          <p className="text-xs text-slate-600">
            Restore any `.json` backup on a fresh device. Validates schema & checksum and previews
            record counts before applying Replace or Merge.
          </p>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100">
            <Upload className="h-4 w-4 text-emerald-600" /> Choose Backup JSON File
            <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>
      </div>

      {/* 3: Daily Automatic Local Download */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Clock className="h-5 w-5 text-amber-600" />
            <span>3. Daily Automatic Local Download</span>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800">
            <input
              type="checkbox"
              checked={Boolean(settings.dailyLocalBackupEnabled)}
              onChange={(e) => setSetting('dailyLocalBackupEnabled', e.target.checked)}
              className="h-4 w-4 rounded text-indigo-600"
            />
            <span>Enable Daily Auto-Download</span>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <label className="flex items-center gap-2">
            <span>Preferred Daily Time:</span>
            <input
              type="time"
              value={settings.dailyLocalBackupTime || '21:00'}
              onChange={(e) => setSetting('dailyLocalBackupTime', e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold"
            />
          </label>
          <div>
            Last Local Backup Date:{' '}
            <b className="text-slate-900">{settings.lastLocalBackupDate || 'Never'}</b>
          </div>
        </div>
      </div>

      {/* 4: Zero-Backend Google Drive Auto-Backup */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Cloud className="h-5 w-5 text-sky-600" />
            <span>4. Google Drive Cloud Backup (100% Free Client-Side)</span>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
          >
            <HelpCircle className="h-4 w-4" /> Free Setup Guide
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/60 px-3.5 py-2 text-xs text-sky-900">
          <div>
            <span className="font-semibold">Your App Origin URL:</span>{' '}
            <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold text-sky-800 border border-sky-200">
              {window.location.origin}
            </code>
            <span className="ml-2 text-[11px] text-sky-700">
              (Paste under <b>Authorized JavaScript origins</b> — no trailing <code>/</code>)
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(window.location.origin);
              addToast(`Copied origin: ${window.location.origin}`, 'success', 2500);
            }}
            className="rounded-lg bg-white border border-sky-300 px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
          >
            Copy Origin
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-8">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Google OAuth 2.0 Client ID (`drive.file` scope — zero backend required)
            </label>
            <input
              type="text"
              value={clientIdDraft}
              onChange={(e) => setClientIdDraft(e.target.value)}
              onBlur={() => setSetting('googleClientId', clientIdDraft.trim())}
              placeholder="1234567890-abcdefg.apps.googleusercontent.com"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="flex items-end gap-2 sm:col-span-4">
            <button
              type="button"
              disabled={driveBusy || !isOnline}
              onClick={handleConnectDrive}
              className="flex-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {driveToken ? 'Reconnect Google' : 'Sign in with Google'}
            </button>
            {driveToken && (
              <button
                type="button"
                onClick={() => {
                  clearDriveSession();
                  setDriveToken(null);
                  setDriveFiles([]);
                }}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-600"
              >
                Sign Out
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-slate-50 p-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={Boolean(settings.googleDriveAutoBackupEnabled)}
                onChange={(e) => setSetting('googleDriveAutoBackupEnabled', e.target.checked)}
                className="h-4 w-4 rounded text-indigo-600"
              />
              <span>Daily Auto-Backup (24h)</span>
            </label>
            <label className="flex items-center gap-2 text-slate-700">
              <span>Auto-Prune (Keep Latest):</span>
              <input
                type="number"
                min="1"
                max="100"
                value={settings.googleDriveAutoPruneCount ?? 15}
                onChange={(e) =>
                  setSetting('googleDriveAutoPruneCount', Math.max(1, Number(e.target.value || 15)))
                }
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-bold"
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={driveBusy || !isOnline || !clientIdDraft.trim()}
              onClick={handleBackupNowToDrive}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <CloudUpload className="h-4 w-4" /> Backup Now to Drive
            </button>
            {driveToken && (
              <button
                type="button"
                disabled={driveBusy}
                onClick={() => refreshDriveFiles(driveToken)}
                className="rounded-xl border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-100"
                title="Refresh Drive Backups"
              >
                <RefreshCw className={`h-4 w-4 ${driveBusy ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
          <span>
            Last Cloud Sync:{' '}
            <b className="text-slate-800">{formatDateTime(settings.lastDriveBackupAt)}</b>
          </span>
          {settings.lastDriveBackupStatus && (
            <span className="inline-flex items-center gap-1 text-slate-700">
              {settings.pendingDriveBackup ? (
                <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              )}
              {settings.lastDriveBackupStatus}
            </span>
          )}
        </div>

        {driveFiles.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="bg-slate-50 px-3 py-2 text-[11px] font-bold uppercase text-slate-500">
              Backups in Drive Folder: POS_Auto_Backups ({driveFiles.length})
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
              {driveFiles.map((f) => (
                <div key={f.id} className="flex items-center justify-between px-3 py-2 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-800">{f.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {formatDateTime(f.createdTime)} •{' '}
                      {f.size ? `${(Number(f.size) / 1024).toFixed(1)} KB` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRestoreFromDrive(f)}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1 font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Restore
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Restore Validation Preview Modal */}
      {restorePreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-emerald-700">
                <ShieldCheck className="h-5 w-5" />
                <span>Backup Verified — Ready to Restore</span>
              </div>
              <button onClick={() => setRestorePreview(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 p-4 text-xs space-y-1.5">
              <div>
                Source: <b>{restoreSourceLabel}</b>
              </div>
              <div>
                Exported At: <b>{formatDateTime(restorePreview.summary.exportedAt)}</b>
              </div>
              <div className="pt-2 font-semibold text-slate-800">
                Found {restorePreview.summary.products} items ({restorePreview.summary.variants}{' '}
                variants), {restorePreview.summary.sales} invoices,{' '}
                {restorePreview.summary.customers} customers, {restorePreview.summary.suppliers}{' '}
                suppliers, {restorePreview.summary.purchases} POs ({restorePreview.summary.totalRecords}{' '}
                total records).
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={restoring}
                onClick={() => handleConfirmRestore('replace')}
                className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Replace All Data (Clean Restore)
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => handleConfirmRestore('merge')}
                className="rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Merge / Skip Duplicates
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Free Google Cloud Console Client ID Setup Guide Modal */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-3 text-xs text-slate-700">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Free Google Drive OAuth Client ID Setup
              </h3>
              <button onClick={() => setHelpOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <ol className="list-decimal pl-5 space-y-2 leading-relaxed">
              <li>
                Open <b>Google Cloud Console</b> (<code>console.cloud.google.com</code>) and create
                a free project (zero billing required).
              </li>
              <li>
                Go to <b>APIs & Services → Library</b>, search for <b>Google Drive API</b>, and
                click <b>Enable</b>.
              </li>
              <li>
                Go to <b>OAuth consent screen</b>, select <b>External</b>, enter app name{' '}
                <b>OmniPOS</b>, and add your Gmail address as a <b>Test user</b>.
              </li>
              <li>
                Go to <b>Credentials → Create Credentials → OAuth client ID</b> and choose{' '}
                <b>Web application</b>.
              </li>
              <li>
                Under <b>Authorized JavaScript origins</b>, add your app URL:{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                  {window.location.origin}
                </code>
              </li>
              <li>
                Copy the generated <b>Client ID</b>, paste it above, and click{' '}
                <b>Sign in with Google</b>! OmniPOS uses the restricted <code>drive.file</code>{' '}
                scope so it only accesses backups it creates in <code>POS_Auto_Backups</code>.
              </li>
            </ol>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setHelpOpen(false)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hostinger MySQL Setup Guide Modal */}
      {mysqlHelpOpen && (
        <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="animate-modal-pop w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-3 text-xs text-slate-700">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Hostinger MySQL & Hosting Setup Guide
              </h3>
              <button onClick={() => setMysqlHelpOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <ol className="list-decimal pl-5 space-y-2 leading-relaxed">
              <li>
                In <b>Hostinger hPanel → Databases → Management</b>, create a new MySQL database
                and user (note down DB Name, Username, and Password).
              </li>
              <li>
                Click <b>Enter phpMyAdmin</b> next to that database, go to the <b>Import</b> tab,
                and upload <code>hostinger/schema.sql</code> from this project.
              </li>
              <li>
                Run <code>npm run build</code> locally and upload the entire contents of{' '}
                <code>dist/</code> into Hostinger <b>File Manager → public_html/</b>.
              </li>
              <li>
                Inside <code>public_html/api/</code>, rename <code>config.example.php</code> to{' '}
                <code>config.php</code>, enter your Hostinger MySQL credentials, and set a strong
                random <code>api_key</code>.
              </li>
              <li>
                Open your domain in the browser, enter <code>https://yourdomain.com/api</code> and
                your <code>api_key</code> above, click <b>Test DB</b>, and turn on{' '}
                <b>Auto-Sync</b>!
              </li>
            </ol>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setMysqlHelpOpen(false)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
