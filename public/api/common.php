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
    header('Access-Control-Allow-Headers: Content-Type, X-API-Key, Authorization');
    header('Content-Type: application/json; charset=utf-8');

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

function verifyApiKey($config) {
    $expected = (string)($config['api_key'] ?? '');
    if ($expected === '' || $expected === 'CHANGE_THIS_TO_A_LONG_SECRET_KEY') {
        sendJson(['ok' => false, 'error' => 'Server api_key is not configured in api/config.php.'], 500);
    }

    $provided = '';
    if (!empty($_SERVER['HTTP_X_API_KEY'])) {
        $provided = (string)$_SERVER['HTTP_X_API_KEY'];
    } elseif (!empty($_GET['apiKey'])) {
        $provided = (string)$_GET['apiKey'];
    }

    if ($provided === '' || !hash_equals($expected, $provided)) {
        sendJson(['ok' => false, 'error' => 'Unauthorized: Invalid Sync API Key.'], 401);
    }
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

/**
 * Strict mapping between Dexie store names/fields and MySQL table/column names.
 * Prevents arbitrary SQL injection and handles JSON & numeric/boolean conversions cleanly.
 */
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
                'pin' => ['pin', 'str'],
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
