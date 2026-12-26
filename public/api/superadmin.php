<?php
/**
 * Super Admin Subscription & Store Management API.
 * PRIVACY GUARANTEE: Strictly isolated from all store business tables
 * (never reads products, variants, sales, customers, suppliers, or ledgers).
 */
require_once __DIR__ . '/common.php';

$config = loadConfig();
sendCorsAndPreflight($config);
$pdo = getPdo($config);
$sa = requireSuperAdminAuth($config, $pdo);
ensureStoresBackupConfigColumn($pdo);

$action = $_GET['action'] ?? 'list_stores';

if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'list_stores') {
    try {
        $stores = $pdo->query('SELECT * FROM `stores` ORDER BY `created_at` DESC')->fetchAll();
        $adminStmt = $pdo->prepare('SELECT `id`, `name`, `is_active` FROM `users` WHERE `store_id` = :sid AND `role` = "admin" LIMIT 1');

        $out = [];
        foreach ($stores as $s) {
            $adminStmt->execute([':sid' => $s['id']]);
            $admin = $adminStmt->fetch();
            $item = formatStorePublic($s);
            $item['adminUser'] = $admin ? ['id' => $admin['id'], 'name' => $admin['name']] : null;
            $out[] = $item;
        }
    } catch (PDOException $e) {
        sendJson([
            'ok' => false,
            'error' => 'Database schema outdated (missing store_id/multi-tenant tables). Export JSON backup, drop old tables, and re-import hostinger/schema.sql in phpMyAdmin.',
        ], 500);
    }

    sendJson(['ok' => true, 'stores' => $out, 'superAdmin' => $sa['username']]);
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $raw = file_get_contents('php://input');
    $body = json_decode($raw, true);
    if (!is_array($body)) $body = [];

    if ($action === 'create_store') {
        $storeCode = strtoupper(preg_replace('/[^A-Za-z0-9_-]/', '', trim((string)($body['storeCode'] ?? ''))));
        $storeName = trim((string)($body['storeName'] ?? ''));
        $ownerName = trim((string)($body['ownerName'] ?? ''));
        $ownerPhone = trim((string)($body['ownerPhone'] ?? ''));
        $ownerEmail = trim((string)($body['ownerEmail'] ?? ''));
        $planName = trim((string)($body['planName'] ?? 'Yearly'));
        $expiresAt = trim((string)($body['subscriptionExpiresAt'] ?? gmdate('Y-m-d', strtotime('+1 year'))));
        $adminUsername = trim((string)($body['adminUsername'] ?? $ownerName ?: $storeName));
        $adminPassword = (string)($body['adminPassword'] ?? '');
        $notes = trim((string)($body['notes'] ?? ''));

        if ($storeCode === '' || $storeName === '' || $adminUsername === '' || strlen($adminPassword) < 4) {
            sendJson(['ok' => false, 'error' => 'Store Code, Store Name, Admin Username, and Password (4+ chars) are required.'], 400);
        }

        $dup = $pdo->prepare('SELECT `id` FROM `stores` WHERE UPPER(`store_code`) = :code LIMIT 1');
        $dup->execute([':code' => $storeCode]);
        if ($dup->fetch()) {
            sendJson(['ok' => false, 'error' => "Store Code {$storeCode} already exists."], 409);
        }

        $storeId = 'store_' . strtolower($storeCode) . '_' . substr(bin2hex(random_bytes(4)), 0, 6);
        $userId = 'usr_' . substr(bin2hex(random_bytes(6)), 0, 10);
        $nowIso = gmdate('c');
        $today = gmdate('Y-m-d');
        $nowMs = serverNowMs();

        $pdo->beginTransaction();
        try {
            $backupConfig = normalizeStoreBackupConfig($body['backupConfig'] ?? null);
            $backupConfig['updatedAt'] = $nowMs;
            $pdo->prepare(
                'INSERT INTO `stores` (`id`, `store_code`, `store_name`, `owner_name`, `owner_phone`, `owner_email`, `plan_name`, `status`, `subscription_start`, `subscription_expires_at`, `notes`, `backup_config`, `created_at`, `updated_at`)
                 VALUES (:id, :code, :sname, :oname, :ophone, :oemail, :plan, :st, :sstart, :sexp, :notes, :bcfg, :ca, :ua)'
            )->execute([
                ':id' => $storeId,
                ':code' => $storeCode,
                ':sname' => $storeName,
                ':oname' => $ownerName,
                ':ophone' => $ownerPhone,
                ':oemail' => $ownerEmail,
                ':plan' => $planName,
                ':st' => 'active',
                ':sstart' => $today,
                ':sexp' => $expiresAt,
                ':notes' => $notes,
                ':bcfg' => json_encode($backupConfig, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                ':ca' => $nowIso,
                ':ua' => $nowIso,
            ]);

            $pdo->prepare(
                'INSERT INTO `users` (`store_id`, `id`, `name`, `role`, `password_hash`, `is_active`, `created_at`, `server_updated_at`)
                 VALUES (:sid, :uid, :uname, "admin", :ph, 1, :ca, :ms)'
            )->execute([
                ':sid' => $storeId,
                ':uid' => $userId,
                ':uname' => $adminUsername,
                ':ph' => password_hash($adminPassword, PASSWORD_BCRYPT),
                ':ca' => $nowIso,
                ':ms' => $nowMs,
            ]);

            $pdo->prepare(
                'INSERT INTO `settings` (`store_id`, `setting_key`, `setting_value`, `server_updated_at`)
                 VALUES (:sid, "storeName", :val, :ms)'
            )->execute([
                ':sid' => $storeId,
                ':val' => json_encode($storeName, JSON_UNESCAPED_UNICODE),
                ':ms' => $nowMs,
            ]);

            $pdo->commit();
            sendJson(['ok' => true, 'storeId' => $storeId, 'storeCode' => $storeCode]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            sendJson(['ok' => false, 'error' => 'Failed to create store: ' . $e->getMessage()], 500);
        }
    }

    if ($action === 'update_subscription') {
        $storeId = trim((string)($body['storeId'] ?? ''));
        $status = ($body['status'] ?? 'active') === 'suspended' ? 'suspended' : 'active';
        $planName = trim((string)($body['planName'] ?? 'Yearly'));
        $expiresAt = trim((string)($body['subscriptionExpiresAt'] ?? ''));
        $notes = trim((string)($body['notes'] ?? ''));

        if ($storeId === '' || $expiresAt === '') {
            sendJson(['ok' => false, 'error' => 'storeId and subscriptionExpiresAt are required.'], 400);
        }

        $pdo->prepare(
            'UPDATE `stores` SET `status` = :st, `plan_name` = :plan, `subscription_expires_at` = :exp, `notes` = :notes, `updated_at` = :ua WHERE `id` = :id'
        )->execute([
            ':st' => $status,
            ':plan' => $planName,
            ':exp' => $expiresAt,
            ':notes' => $notes,
            ':ua' => gmdate('c'),
            ':id' => $storeId,
        ]);

        sendJson(['ok' => true, 'message' => 'Subscription updated.']);
    }

    if ($action === 'reset_store_password') {
        $storeId = trim((string)($body['storeId'] ?? ''));
        $newPassword = (string)($body['newPassword'] ?? '');
        if ($storeId === '' || strlen($newPassword) < 4) {
            sendJson(['ok' => false, 'error' => 'storeId and new password (4+ chars) required.'], 400);
        }

        $hash = password_hash($newPassword, PASSWORD_BCRYPT);
        $stmt = $pdo->prepare('UPDATE `users` SET `password_hash` = :ph, `server_updated_at` = :ms WHERE `store_id` = :sid AND `role` = "admin"');
        $stmt->execute([':ph' => $hash, ':ms' => serverNowMs(), ':sid' => $storeId]);

        sendJson(['ok' => true, 'message' => 'Store Admin password reset successfully.']);
    }

    if ($action === 'update_store_backup_config') {
        $storeId = trim((string)($body['storeId'] ?? ''));
        if ($storeId === '') {
            sendJson(['ok' => false, 'error' => 'storeId is required.'], 400);
        }

        $backupConfig = normalizeStoreBackupConfig($body['backupConfig'] ?? []);
        $backupConfig['updatedAt'] = serverNowMs();

        $stmt = $pdo->prepare(
            'UPDATE `stores` SET `backup_config` = :bc, `updated_at` = :ua WHERE `id` = :id'
        );
        $stmt->execute([
            ':bc' => json_encode($backupConfig, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            ':ua' => gmdate('c'),
            ':id' => $storeId,
        ]);

        sendJson(['ok' => true, 'backupConfig' => $backupConfig, 'message' => 'Store Backup & Sync options saved.']);
    }

    if ($action === 'delete_store') {
        $storeId = trim((string)($body['storeId'] ?? ''));
        if ($storeId === '') {
            sendJson(['ok' => false, 'error' => 'storeId is required.'], 400);
        }

        $storeTables = [
            'products', 'variants', 'batches', 'serials', 'sales', 'sale_returns',
            'held_carts', 'purchases', 'stock_adjustments', 'customers', 'suppliers',
            'khata_ledger', 'eod_registers', 'users', 'settings', 'sync_tombstones',
        ];

        $pdo->beginTransaction();
        try {
            foreach ($storeTables as $tbl) {
                $pdo->prepare("DELETE FROM `{$tbl}` WHERE `store_id` = :sid")->execute([':sid' => $storeId]);
            }
            $pdo->prepare('DELETE FROM `stores` WHERE `id` = :sid')->execute([':sid' => $storeId]);
            $pdo->commit();
            sendJson(['ok' => true, 'message' => 'Store and all associated data deleted permanently.']);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            sendJson(['ok' => false, 'error' => 'Failed to delete store: ' . $e->getMessage()], 500);
        }
    }
}

sendJson(['ok' => false, 'error' => 'Invalid Super Admin action.'], 400);
