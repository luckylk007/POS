<?php

function loadConfig() {
    $configPath = __DIR__ . '/config.php';
    if (!file_exists($configPath)) {
        sendJson([
            'ok' => false,
            'error' => 'Missing api/config.php on server. Rename config.example.php to config.php and add your Hostinger MySQL credentials.',
        ], 500);
    }
    return require $configPath;
}

function sendCorsAndPreflight($config) {
    $origin = $config['allowed_origin'] ?? '*';
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-Session-Token, X-API-Key, Authorization');
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Expires: 0');

    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

function sendJson($data, $statusCode = 200) {
    http_response_code($statusCode);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function getPdo($config) {
    $dsn = sprintf(
        'mysql:host=%s;dbname=%s;charset=utf8mb4',
        $config['db_host'] ?? 'localhost',
        $config['db_name'] ?? ''
    );
    try {
        return new PDO($dsn, $config['db_user'] ?? '', $config['db_pass'] ?? '', [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    } catch (PDOException $e) {
        sendJson(['ok' => false, 'error' => 'MySQL connection failed: ' . $e->getMessage()], 500);
    }
}

function serverNowMs() {
    return (int)round(microtime(true) * 1000);
}

function getSigningSecret($config) {
    $secret = (string)($config['jwt_secret'] ?? '');
    if ($secret !== '' && $secret !== 'CHANGE_THIS_TO_A_RANDOM_64_CHAR_SECRET_KEY') {
        return $secret;
    }
    $fallback = (string)($config['api_key'] ?? '') . '|' . (string)($config['db_pass'] ?? '');
    return hash('sha256', 'omnipos_fallback_' . $fallback);
}

function base64UrlEncode($str) {
    return rtrim(strtr(base64_encode($str), '+/', '-_'), '=');
}

function base64UrlDecode($str) {
    $pad = strlen($str) % 4;
    if ($pad > 0) $str .= str_repeat('=', 4 - $pad);
    return base64_decode(strtr($str, '-_', '+/'));
}

function signToken(array $payload, $secret, $ttlSeconds = 86400 * 30) {
    $payload['iat'] = time();
    $payload['exp'] = time() + $ttlSeconds;
    $body = base64UrlEncode(json_encode($payload, JSON_UNESCAPED_UNICODE));
    $sig = base64UrlEncode(hash_hmac('sha256', $body, $secret, true));
    return $body . '.' . $sig;
}

function verifyToken($token, $secret) {
    $parts = explode('.', (string)$token);
    if (count($parts) !== 2) return null;
    [$body, $sig] = $parts;
    $expectedSig = base64UrlEncode(hash_hmac('sha256', $body, $secret, true));
    if (!hash_equals($expectedSig, $sig)) return null;
    $data = json_decode(base64UrlDecode($body), true);
    if (!is_array($data) || empty($data['exp']) || time() > (int)$data['exp']) {
        return null;
    }
    return $data;
}

function extractBearerToken() {
    if (!empty($_SERVER['HTTP_X_SESSION_TOKEN'])) {
        return trim((string)$_SERVER['HTTP_X_SESSION_TOKEN']);
    }
    $auth = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
    if (stripos($auth, 'Bearer ') === 0) {
        return trim(substr($auth, 7));
    }
    return '';
}

function isStoreSubscriptionActive($storeRow) {
    if (!$storeRow) return [false, 'Store not found.'];
    if (($storeRow['status'] ?? '') !== 'active') {
        return [false, 'Store subscription is suspended. Please contact your provider.'];
    }
    $today = gmdate('Y-m-d');
    $exp = (string)($storeRow['subscription_expires_at'] ?? '');
    if ($exp !== '' && $exp < $today) {
        return [false, "Store subscription expired on {$exp}. Please renew to continue."];
    }
    return [true, ''];
}

function defaultStoreBackupConfig() {
    return [
        'visibility' => [
            'mysqlSync' => false,
            'jsonExport' => false,
            'jsonImport' => false,
            'googleDrive' => false,
        ],
        'mysqlAutoSync' => true,
        'mysqlApiBaseUrl' => '',
        'dailyLocalBackupEnabled' => false,
        'dailyLocalBackupTime' => '21:00',
        'googleClientId' => '',
        'googleDriveAutoBackupEnabled' => false,
        'googleDriveAutoPruneCount' => 15,
        'updatedAt' => 0,
        'dataResetAt' => 0,
        'lastResetTables' => [],
    ];
}

function normalizeStoreBackupConfig($raw) {
    $parsed = is_string($raw) ? json_decode($raw, true) : (is_array($raw) ? $raw : []);
    if (!is_array($parsed)) $parsed = [];
    $vis = is_array($parsed['visibility'] ?? null) ? $parsed['visibility'] : [];
    $resetTables = is_array($parsed['lastResetTables'] ?? null)
        ? array_values(array_filter($parsed['lastResetTables'], 'is_string'))
        : [];
    return [
        'visibility' => [
            'mysqlSync' => !empty($vis['mysqlSync']),
            'jsonExport' => !empty($vis['jsonExport']),
            'jsonImport' => !empty($vis['jsonImport']),
            'googleDrive' => !empty($vis['googleDrive']),
        ],
        'mysqlAutoSync' => array_key_exists('mysqlAutoSync', $parsed) ? !empty($parsed['mysqlAutoSync']) : true,
        'mysqlApiBaseUrl' => trim((string)($parsed['mysqlApiBaseUrl'] ?? '')),
        'dailyLocalBackupEnabled' => !empty($parsed['dailyLocalBackupEnabled']),
        'dailyLocalBackupTime' => trim((string)($parsed['dailyLocalBackupTime'] ?? '21:00')) ?: '21:00',
        'googleClientId' => trim((string)($parsed['googleClientId'] ?? '')),
        'googleDriveAutoBackupEnabled' => !empty($parsed['googleDriveAutoBackupEnabled']),
        'googleDriveAutoPruneCount' => max(1, min(100, (int)($parsed['googleDriveAutoPruneCount'] ?? 15))),
        'updatedAt' => (int)($parsed['updatedAt'] ?? 0),
        'dataResetAt' => (int)($parsed['dataResetAt'] ?? 0),
        'lastResetTables' => $resetTables,
    ];
}

function ensureStoresBackupConfigColumn($pdo) {
    try {
        $col = $pdo->query("SHOW COLUMNS FROM `stores` LIKE 'backup_config'")->fetch();
        if (!$col) {
            $pdo->exec('ALTER TABLE `stores` ADD COLUMN `backup_config` LONGTEXT NULL AFTER `notes`');
        }
    } catch (PDOException $e) {
        // Ignore if stores table itself is missing; caller handles schema error cleanly.
    }
}

function formatStorePublic($row) {
    return [
        'id' => $row['id'],
        'storeCode' => $row['store_code'],
        'storeName' => $row['store_name'],
        'ownerName' => $row['owner_name'] ?? '',
        'ownerPhone' => $row['owner_phone'] ?? '',
        'ownerEmail' => $row['owner_email'] ?? '',
        'planName' => $row['plan_name'] ?? 'Yearly',
        'status' => $row['status'] ?? 'active',
        'subscriptionStart' => $row['subscription_start'] ?? '',
        'subscriptionExpiresAt' => $row['subscription_expires_at'] ?? '',
        'notes' => $row['notes'] ?? '',
        'backupConfig' => normalizeStoreBackupConfig($row['backup_config'] ?? null),
        'createdAt' => $row['created_at'] ?? '',
    ];
}

function requireStoreAuth($config, $pdo) {
    $token = extractBearerToken();
    $payload = verifyToken($token, getSigningSecret($config));
    if (!$payload || ($payload['kind'] ?? '') !== 'store_user' || empty($payload['storeId']) || empty($payload['userId'])) {
        sendJson(['ok' => false, 'code' => 'UNAUTHORIZED', 'error' => 'Session expired or invalid. Please login again.'], 401);
    }

    $storeStmt = $pdo->prepare('SELECT * FROM `stores` WHERE `id` = :id LIMIT 1');
    $storeStmt->execute([':id' => $payload['storeId']]);
    $store = $storeStmt->fetch();

    [$active, $msg] = isStoreSubscriptionActive($store);
    if (!$active) {
        sendJson(['ok' => false, 'code' => 'SUBSCRIPTION_INACTIVE', 'error' => $msg], 403);
    }

    $userStmt = $pdo->prepare('SELECT `id`, `name`, `role`, `is_active` FROM `users` WHERE `store_id` = :sid AND `id` = :uid LIMIT 1');
    $userStmt->execute([':sid' => $payload['storeId'], ':uid' => $payload['userId']]);
    $user = $userStmt->fetch();
    if (!$user || !$user['is_active']) {
        sendJson(['ok' => false, 'code' => 'UNAUTHORIZED', 'error' => 'User account disabled or removed.'], 401);
    }

    return [
        'storeId' => $store['id'],
        'store' => $store,
        'userId' => $user['id'],
        'userName' => $user['name'],
        'role' => $user['role'],
    ];
}

function requireSuperAdminAuth($config, $pdo) {
    $token = extractBearerToken();
    $payload = verifyToken($token, getSigningSecret($config));
    if (!$payload || ($payload['kind'] ?? '') !== 'super_admin' || empty($payload['superAdminId'])) {
        sendJson(['ok' => false, 'code' => 'UNAUTHORIZED', 'error' => 'Super Admin session expired or invalid.'], 401);
    }

    $stmt = $pdo->prepare('SELECT `id`, `username` FROM `super_admins` WHERE `id` = :id LIMIT 1');
    $stmt->execute([':id' => $payload['superAdminId']]);
    $sa = $stmt->fetch();
    if (!$sa) {
        sendJson(['ok' => false, 'code' => 'UNAUTHORIZED', 'error' => 'Super Admin account not found.'], 401);
    }
    return $sa;
}

function getTableSpecs() {
    return [
        'products' => [
            'sql' => 'products',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'name' => ['name', 'str'],
                'categories' => ['categories', 'json'],
                'brand' => ['brand', 'str'],
                'hsnCode' => ['hsn_code', 'str'],
                'taxRate' => ['tax_rate', 'float'],
                'taxMode' => ['tax_mode', 'str'],
                'baseUnit' => ['base_unit', 'str'],
                'uomConversions' => ['uom_conversions', 'json'],
                'trackBatchExpiry' => ['track_batch_expiry', 'bool'],
                'trackSerial' => ['track_serial', 'bool'],
                'customMetadata' => ['custom_metadata', 'json'],
                'minStockThreshold' => ['min_stock_threshold', 'float'],
                'isActive' => ['is_active', 'bool'],
                'createdAt' => ['created_at', 'str'],
                'updatedAt' => ['updated_at', 'str'],
            ],
        ],
        'variants' => [
            'sql' => 'variants',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'productId' => ['product_id', 'str'],
                'variantName' => ['variant_name', 'str'],
                'attributes' => ['attributes', 'json'],
                'sku' => ['sku', 'str'],
                'barcode' => ['barcode', 'str'],
                'extraBarcodes' => ['extra_barcodes', 'json'],
                'costPrice' => ['cost_price', 'float'],
                'retailPrice' => ['retail_price', 'float'],
                'wholesalePrice' => ['wholesale_price', 'float'],
                'vipPrice' => ['vip_price', 'float'],
                'stock' => ['stock', 'float'],
                'minStockThreshold' => ['min_stock_threshold', 'float'],
                'updatedAt' => ['updated_at', 'str'],
            ],
        ],
        'batches' => [
            'sql' => 'batches',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'productId' => ['product_id', 'str'],
                'variantId' => ['variant_id', 'str'],
                'batchNumber' => ['batch_number', 'str'],
                'mfgDate' => ['mfg_date', 'str'],
                'expiryDate' => ['expiry_date', 'str'],
                'costPrice' => ['cost_price', 'float'],
                'quantity' => ['quantity', 'float'],
                'initialQuantity' => ['initial_quantity', 'float'],
                'purchaseId' => ['purchase_id', 'str'],
                'createdAt' => ['created_at', 'str'],
            ],
        ],
        'serials' => [
            'sql' => 'serials',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'productId' => ['product_id', 'str'],
                'variantId' => ['variant_id', 'str'],
                'serialNumber' => ['serial_number', 'str'],
                'status' => ['status', 'str'],
                'purchaseId' => ['purchase_id', 'str'],
                'saleId' => ['sale_id', 'str'],
                'costPrice' => ['cost_price', 'float'],
                'createdAt' => ['created_at', 'str'],
                'updatedAt' => ['updated_at', 'str'],
            ],
        ],
        'sales' => [
            'sql' => 'sales',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'invoiceNumber' => ['invoice_number', 'str'],
                'createdAt' => ['created_at', 'str'],
                'customerId' => ['customer_id', 'str'],
                'customerName' => ['customer_name', 'str'],
                'customerPhone' => ['customer_phone', 'str'],
                'priceTier' => ['price_tier', 'str'],
                'cashierId' => ['cashier_id', 'str'],
                'cashierName' => ['cashier_name', 'str'],
                'items' => ['items', 'json'],
                'subtotal' => ['subtotal', 'float'],
                'itemDiscountTotal' => ['item_discount_total', 'float'],
                'cartDiscountType' => ['cart_discount_type', 'str'],
                'cartDiscountValue' => ['cart_discount_value', 'float'],
                'cartDiscountAmount' => ['cart_discount_amount', 'float'],
                'taxTotal' => ['tax_total', 'float'],
                'taxBreakdown' => ['tax_breakdown', 'json'],
                'grandTotal' => ['grand_total', 'float'],
                'payments' => ['payments', 'json'],
                'paidAmount' => ['paid_amount', 'float'],
                'creditAmount' => ['credit_amount', 'float'],
                'changeGiven' => ['change_given', 'float'],
                'status' => ['status', 'str'],
                'notes' => ['notes', 'str'],
            ],
        ],
        'saleReturns' => [
            'sql' => 'sale_returns',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'returnNumber' => ['return_number', 'str'],
                'saleId' => ['sale_id', 'str'],
                'invoiceNumber' => ['invoice_number', 'str'],
                'customerId' => ['customer_id', 'str'],
                'customerName' => ['customer_name', 'str'],
                'items' => ['items', 'json'],
                'totalRefund' => ['total_refund', 'float'],
                'refundMode' => ['refund_mode', 'str'],
                'reason' => ['reason', 'str'],
                'processedBy' => ['processed_by', 'str'],
                'createdAt' => ['created_at', 'str'],
            ],
        ],
        'heldCarts' => [
            'sql' => 'held_carts',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'label' => ['label', 'str'],
                'customerId' => ['customer_id', 'str'],
                'priceTier' => ['price_tier', 'str'],
                'items' => ['items', 'json'],
                'cartDiscountType' => ['cart_discount_type', 'str'],
                'cartDiscountValue' => ['cart_discount_value', 'float'],
                'notes' => ['notes', 'str'],
                'createdAt' => ['created_at', 'str'],
            ],
        ],
        'purchases' => [
            'sql' => 'purchases',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'poNumber' => ['po_number', 'str'],
                'supplierId' => ['supplier_id', 'str'],
                'supplierName' => ['supplier_name', 'str'],
                'invoiceRef' => ['invoice_ref', 'str'],
                'status' => ['status', 'str'],
                'items' => ['items', 'json'],
                'totalAmount' => ['total_amount', 'float'],
                'paidAmount' => ['paid_amount', 'float'],
                'balanceDue' => ['balance_due', 'float'],
                'paymentMode' => ['payment_mode', 'str'],
                'createdAt' => ['created_at', 'str'],
                'createdBy' => ['created_by', 'str'],
            ],
        ],
        'stockAdjustments' => [
            'sql' => 'stock_adjustments',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'productId' => ['product_id', 'str'],
                'variantId' => ['variant_id', 'str'],
                'productName' => ['product_name', 'str'],
                'variantName' => ['variant_name', 'str'],
                'adjustmentType' => ['adjustment_type', 'str'],
                'quantity' => ['quantity', 'float'],
                'reasonCode' => ['reason_code', 'str'],
                'notes' => ['notes', 'str'],
                'batchId' => ['batch_id', 'str'],
                'serialNumbers' => ['serial_numbers', 'json'],
                'previousStock' => ['previous_stock', 'float'],
                'newStock' => ['new_stock', 'float'],
                'userId' => ['user_id', 'str'],
                'userName' => ['user_name', 'str'],
                'createdAt' => ['created_at', 'str'],
            ],
        ],
        'customers' => [
            'sql' => 'customers',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'name' => ['name', 'str'],
                'phone' => ['phone', 'str'],
                'email' => ['email', 'str'],
                'address' => ['address', 'str'],
                'gstin' => ['gstin', 'str'],
                'priceTier' => ['price_tier', 'str'],
                'creditBalance' => ['credit_balance', 'float'],
                'storeCredit' => ['store_credit', 'float'],
                'createdAt' => ['created_at', 'str'],
                'updatedAt' => ['updated_at', 'str'],
            ],
        ],
        'suppliers' => [
            'sql' => 'suppliers',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'name' => ['name', 'str'],
                'phone' => ['phone', 'str'],
                'email' => ['email', 'str'],
                'address' => ['address', 'str'],
                'gstin' => ['gstin', 'str'],
                'payableBalance' => ['payable_balance', 'float'],
                'createdAt' => ['created_at', 'str'],
                'updatedAt' => ['updated_at', 'str'],
            ],
        ],
        'khataLedger' => [
            'sql' => 'khata_ledger',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'partyType' => ['party_type', 'str'],
                'partyId' => ['party_id', 'str'],
                'partyName' => ['party_name', 'str'],
                'type' => ['type', 'str'],
                'amount' => ['amount', 'float'],
                'balanceAfter' => ['balance_after', 'float'],
                'paymentMode' => ['payment_mode', 'str'],
                'referenceId' => ['reference_id', 'str'],
                'referenceNumber' => ['reference_number', 'str'],
                'notes' => ['notes', 'str'],
                'createdAt' => ['created_at', 'str'],
                'createdBy' => ['created_by', 'str'],
            ],
        ],
        'eodRegisters' => [
            'sql' => 'eod_registers',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'date' => ['date', 'str'],
                'openingCash' => ['opening_cash', 'float'],
                'cashSales' => ['cash_sales', 'float'],
                'cashRefunds' => ['cash_refunds', 'float'],
                'cashKhataIn' => ['cash_khata_in', 'float'],
                'cashSupplierOut' => ['cash_supplier_out', 'float'],
                'expenses' => ['expenses', 'json'],
                'expensesTotal' => ['expenses_total', 'float'],
                'expectedCash' => ['expected_cash', 'float'],
                'actualCountedCash' => ['actual_counted_cash', 'nullable_float'],
                'discrepancy' => ['discrepancy', 'float'],
                'status' => ['status', 'str'],
                'notes' => ['notes', 'str'],
                'closedBy' => ['closed_by', 'str'],
                'openedAt' => ['opened_at', 'str'],
                'closedAt' => ['closed_at', 'str'],
            ],
        ],
        'users' => [
            'sql' => 'users',
            'pk' => ['id', 'id'],
            'cols' => [
                'id' => ['id', 'str'],
                'name' => ['name', 'str'],
                'role' => ['role', 'str'],
                'isActive' => ['is_active', 'bool'],
                'createdAt' => ['created_at', 'str'],
            ],
        ],
        'settings' => [
            'sql' => 'settings',
            'pk' => ['key', 'setting_key'],
            'cols' => [
                'key' => ['setting_key', 'str'],
                'value' => ['setting_value', 'json'],
            ],
        ],
    ];
}

function encodeColValue($val, $type) {
    if ($type === 'json') {
        return json_encode($val, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    if ($type === 'bool') {
        return $val ? 1 : 0;
    }
    if ($type === 'float') {
        return (float)($val ?? 0);
    }
    if ($type === 'nullable_float') {
        return ($val === null || $val === '') ? null : (float)$val;
    }
    return $val === null ? '' : (string)$val;
}

function decodeColValue($val, $type) {
    if ($type === 'json') {
        if ($val === null || $val === '') return null;
        $decoded = json_decode($val, true);
        return json_last_error() === JSON_ERROR_NONE ? $decoded : null;
    }
    if ($type === 'bool') {
        return (bool)$val;
    }
    if ($type === 'float') {
        return (float)$val;
    }
    if ($type === 'nullable_float') {
        return $val === null ? null : (float)$val;
    }
    return $val === null ? '' : (string)$val;
}
