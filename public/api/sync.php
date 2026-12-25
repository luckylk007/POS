<?php
require_once __DIR__ . '/common.php';

$config = loadConfig();
sendCorsAndPreflight($config);
$pdo = getPdo($config);
$auth = requireStoreAuth($config, $pdo);

$storeId = $auth['storeId'];
$specs = getTableSpecs();
$action = $_GET['action'] ?? '';

if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'pull') {
    $since = max(0, (int)($_GET['since'] ?? 0));
    $nowMs = serverNowMs();
    $data = [];
    $counts = [];

    foreach ($specs as $jsName => $spec) {
        $sqlTable = $spec['sql'];
        if ($since > 0) {
            $stmt = $pdo->prepare("SELECT * FROM `{$sqlTable}` WHERE `store_id` = :sid AND `server_updated_at` > :since");
            $stmt->execute([':sid' => $storeId, ':since' => $since]);
        } else {
            $stmt = $pdo->prepare("SELECT * FROM `{$sqlTable}` WHERE `store_id` = :sid");
            $stmt->execute([':sid' => $storeId]);
        }
        $rows = $stmt->fetchAll();

        $outRows = [];
        foreach ($rows as $row) {
            $item = [];
            foreach ($spec['cols'] as $jsKey => [$sqlCol, $type]) {
                if (array_key_exists($sqlCol, $row)) {
                    $item[$jsKey] = decodeColValue($row[$sqlCol], $type);
                }
            }
            $outRows[] = $item;
        }
        $data[$jsName] = $outRows;
        $counts[$jsName] = count($outRows);
    }

    // Also return tombstones deleted since `$since` so other devices in the same store stay in sync
    $tombstones = [];
    if ($since > 0) {
        $tStmt = $pdo->prepare('SELECT `table_name`, `record_id` FROM `sync_tombstones` WHERE `store_id` = :sid AND `deleted_at` > :since');
        $tStmt->execute([':sid' => $storeId, ':since' => $since]);
        foreach ($tStmt->fetchAll() as $tRow) {
            $tombstones[] = ['table' => $tRow['table_name'], 'id' => $tRow['record_id']];
        }
    }

    sendJson([
        'ok' => true,
        'serverTime' => $nowMs,
        'since' => $since,
        'store' => formatStorePublic($auth['store']),
        'counts' => $counts,
        'data' => $data,
        'tombstones' => $tombstones,
    ]);
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $action === 'push') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);

    if (!is_array($payload) || !isset($payload['data']) || !is_array($payload['data'])) {
        sendJson(['ok' => false, 'error' => 'Invalid sync JSON payload.'], 400);
    }

    $tombstones = is_array($payload['tombstones'] ?? null) ? $payload['tombstones'] : [];
    $nowMs = serverNowMs();
    $upserted = 0;
    $deleted = 0;

    try {
        $pdo->beginTransaction();

        foreach ($specs as $jsName => $spec) {
            $rows = $payload['data'][$jsName] ?? null;
            if (!is_array($rows) || empty($rows)) continue;

            // Only store admins can mutate users via sync
            if ($jsName === 'users') {
                if ($auth['role'] !== 'admin') continue;
                $stmt = $pdo->prepare(
                    'INSERT INTO `users` (`store_id`, `id`, `name`, `role`, `password_hash`, `is_active`, `created_at`, `server_updated_at`)
                     VALUES (:store_id, :id, :name, :role, :password_hash, :is_active, :created_at, :server_updated_at)
                     ON DUPLICATE KEY UPDATE `name` = VALUES(`name`), `role` = VALUES(`role`), `is_active` = VALUES(`is_active`), `server_updated_at` = VALUES(`server_updated_at`)'
                );
                foreach ($rows as $row) {
                    if (!is_array($row) || empty($row['id'])) continue;
                    $rawPass = (string)($row['newPassword'] ?? $row['pin'] ?? '');
                    $hash = $rawPass !== '' ? password_hash($rawPass, PASSWORD_BCRYPT) : '';
                    $stmt->execute([
                        ':store_id' => $storeId,
                        ':id' => (string)$row['id'],
                        ':name' => (string)($row['name'] ?? ''),
                        ':role' => ($row['role'] ?? 'cashier') === 'admin' ? 'admin' : 'cashier',
                        ':password_hash' => $hash,
                        ':is_active' => !empty($row['isActive']) ? 1 : 0,
                        ':created_at' => (string)($row['createdAt'] ?? gmdate('c')),
                        ':server_updated_at' => $nowMs,
                    ]);
                    $upserted++;
                }
                continue;
            }

            $sqlTable = $spec['sql'];
            $colNames = ['`store_id`', '`server_updated_at`'];
            $placeholders = [':store_id', ':server_updated_at'];
            $updates = ['`server_updated_at` = VALUES(`server_updated_at`)'];
            $pkSqlCol = $spec['pk'][1];

            foreach ($spec['cols'] as $jsKey => [$sqlCol, $type]) {
                $colNames[] = "`{$sqlCol}`";
                $placeholders[] = ":{$sqlCol}";
                if ($sqlCol !== $pkSqlCol) {
                    $updates[] = "`{$sqlCol}` = VALUES(`{$sqlCol}`)";
                }
            }

            $sql = sprintf(
                'INSERT INTO `%s` (%s) VALUES (%s) ON DUPLICATE KEY UPDATE %s',
                $sqlTable,
                implode(', ', $colNames),
                implode(', ', $placeholders),
                implode(', ', $updates)
            );
            $stmt = $pdo->prepare($sql);

            foreach ($rows as $row) {
                if (!is_array($row)) continue;
                $params = [
                    ':store_id' => $storeId,
                    ':server_updated_at' => $nowMs,
                ];
                foreach ($spec['cols'] as $jsKey => [$sqlCol, $type]) {
                    $val = $row[$jsKey] ?? null;
                    $params[":{$sqlCol}"] = encodeColValue($val, $type);
                }
                $stmt->execute($params);
                $upserted++;
            }
        }

        if (!empty($tombstones)) {
            $tombInsert = $pdo->prepare(
                'INSERT INTO `sync_tombstones` (`store_id`, `table_name`, `record_id`, `deleted_at`)
                 VALUES (:sid, :tbl, :rid, :ts)
                 ON DUPLICATE KEY UPDATE `deleted_at` = VALUES(`deleted_at`)'
            );
            foreach ($tombstones as $tomb) {
                $jsTable = $tomb['table'] ?? '';
                $id = $tomb['id'] ?? '';
                if (!$jsTable || $id === '' || !isset($specs[$jsTable])) continue;
                if ($jsTable === 'users' && $auth['role'] !== 'admin') continue;

                $spec = $specs[$jsTable];
                $sqlTable = $spec['sql'];
                $pkSqlCol = $spec['pk'][1];

                $delStmt = $pdo->prepare("DELETE FROM `{$sqlTable}` WHERE `store_id` = :sid AND `{$pkSqlCol}` = :pk");
                $delStmt->execute([':sid' => $storeId, ':pk' => (string)$id]);
                $deleted += $delStmt->rowCount();

                $tombInsert->execute([
                    ':sid' => $storeId,
                    ':tbl' => $jsTable,
                    ':rid' => (string)$id,
                    ':ts' => $nowMs,
                ]);
            }
        }

        $pdo->commit();

        sendJson([
            'ok' => true,
            'serverTime' => $nowMs,
            'upserted' => $upserted,
            'deleted' => $deleted,
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendJson(['ok' => false, 'error' => 'MySQL sync failed: ' . $e->getMessage()], 500);
    }
}

sendJson(['ok' => false, 'error' => 'Unsupported action. Use GET ?action=pull or POST ?action=push.'], 400);
