<?php
require_once __DIR__ . '/common.php';

$config = loadConfig();
sendCorsAndPreflight($config);
$pdo = getPdo($config);

$requiredTables = [
    'stores', 'super_admins', 'sync_tombstones', 'products', 'variants',
    'batches', 'serials', 'sales', 'sale_returns', 'held_carts',
    'purchases', 'stock_adjustments', 'customers', 'suppliers',
    'khata_ledger', 'eod_registers', 'users', 'settings',
];

$missingTables = [];
foreach ($requiredTables as $tbl) {
    try {
        $pdo->query("SELECT 1 FROM `{$tbl}` LIMIT 1");
    } catch (PDOException $e) {
        $missingTables[] = $tbl;
    }
}

$token = extractBearerToken();
$storeInfo = null;
if ($token !== '') {
    $auth = requireStoreAuth($config, $pdo);
    $storeInfo = formatStorePublic($auth['store']);
}

sendJson([
    'ok' => empty($missingTables),
    'message' => empty($missingTables)
        ? 'Connected to Hostinger Multi-Tenant MySQL! All 18 tables verified.'
        : 'Connected to MySQL, but some multi-tenant tables are missing. Import hostinger/schema.sql in phpMyAdmin.',
    'missingTables' => $missingTables,
    'store' => $storeInfo,
    'serverTime' => serverNowMs(),
]);
