<?php
require_once __DIR__ . '/common.php';

$config = loadConfig();
sendCorsAndPreflight($config);
verifyApiKey($config);

$pdo = getPdo($config);
$specs = getTableSpecs();

$tableCounts = [];
$missingTables = [];

foreach ($specs as $jsName => $spec) {
    $sqlTable = $spec['sql'];
    try {
        $stmt = $pdo->query("SELECT COUNT(*) AS cnt FROM `{$sqlTable}`");
        $row = $stmt->fetch();
        $tableCounts[$jsName] = (int)($row['cnt'] ?? 0);
    } catch (PDOException $e) {
        $missingTables[] = $sqlTable;
    }
}

sendJson([
    'ok' => empty($missingTables),
    'message' => empty($missingTables)
        ? 'Connected to Hostinger MySQL successfully! All 15 tables verified.'
        : 'Connected to MySQL, but some tables are missing. Please import hostinger/schema.sql in phpMyAdmin.',
    'missingTables' => $missingTables,
    'counts' => $tableCounts,
    'serverTime' => gmdate('c'),
]);
