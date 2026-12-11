<?php
require_once __DIR__ . '/common.php';

$config = loadConfig();
sendCorsAndPreflight($config);
verifyApiKey($config);

$pdo = getPdo($config);
$specs = getTableSpecs();
$action = $_GET['action'] ?? '';

if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'pull') {
    $data = [];
    $counts = [];

    foreach ($specs as $jsName => $spec) {
        $sqlTable = $spec['sql'];
        $stmt = $pdo->query("SELECT * FROM `{$sqlTable}`");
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

    sendJson([
        'ok' => true,
        'pulledAt' => gmdate('c'),
        'counts' => $counts,
        'data' => $data,
    ]);
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $action === 'push') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);

    if (!is_array($payload) || !isset($payload['data']) || !is_array($payload['data'])) {
        sendJson(['ok' => false, 'error' => 'Invalid sync JSON payload.'], 400);
    }

    $mode = $payload['mode'] ?? 'merge'; // 'merge' | 'replace'
    $tombstones = is_array($payload['tombstones'] ?? null) ? $payload['tombstones'] : [];

    $upserted = 0;
    $deleted = 0;

    try {
        $pdo->beginTransaction();

        if ($mode === 'replace') {
            foreach ($specs as $jsName => $spec) {
                $sqlTable = $spec['sql'];
                $pdo->exec("DELETE FROM `{$sqlTable}`");
            }
        }

        // Upsert rows
        foreach ($specs as $jsName => $spec) {
            $rows = $payload['data'][$jsName] ?? null;
            if (!is_array($rows) || empty($rows)) {
                continue;
            }

            $sqlTable = $spec['sql'];
            $colNames = [];
            $placeholders = [];
            $updates = [];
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
                $params = [];
                foreach ($spec['cols'] as $jsKey => [$sqlCol, $type]) {
                    $val = $row[$jsKey] ?? null;
                    $params[":{$sqlCol}"] = encodeColValue($val, $type);
                }
                $stmt->execute($params);
                $upserted++;
            }
        }

        // Apply deletions (tombstones)
        if ($mode === 'merge' && !empty($tombstones)) {
            foreach ($tombstones as $tomb) {
                $jsTable = $tomb['table'] ?? '';
                $id = $tomb['id'] ?? '';
                if (!$jsTable || $id === '' || !isset($specs[$jsTable])) continue;
                $spec = $specs[$jsTable];
                $sqlTable = $spec['sql'];
                $pkSqlCol = $spec['pk'][1];
                $delStmt = $pdo->prepare("DELETE FROM `{$sqlTable}` WHERE `{$pkSqlCol}` = :pk");
                $delStmt->execute([':pk' => (string)$id]);
                $deleted += $delStmt->rowCount();
            }
        }

        $pdo->commit();

        sendJson([
            'ok' => true,
            'pushedAt' => gmdate('c'),
            'mode' => $mode,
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
