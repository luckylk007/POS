<?php
require_once __DIR__ . '/common.php';

$config = loadConfig();
sendCorsAndPreflight($config);

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    sendJson(['ok' => false, 'error' => 'Method not allowed'], 405);
}

$pdo = getPdo($config);
$secret = getSigningSecret($config);
$action = $_GET['action'] ?? 'login';
$raw = file_get_contents('php://input');
$body = json_decode($raw, true);
if (!is_array($body)) $body = [];

function checkRateLimit($bucket) {
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $file = sys_get_temp_dir() . '/omnipos_rl_' . md5($bucket . '|' . $ip) . '.json';
    $now = time();
    $data = ['fails' => []];
    if (file_exists($file)) {
        $parsed = json_decode((string)@file_get_contents($file), true);
        if (is_array($parsed) && is_array($parsed['fails'] ?? null)) {
            $data['fails'] = array_values(array_filter($parsed['fails'], fn($t) => ($now - (int)$t) < 300));
        }
    }
    if (count($data['fails']) >= 12) {
        sendJson(['ok' => false, 'error' => 'Too many failed attempts. Please wait 5 minutes and try again.'], 429);
    }
    return $file;
}

function recordFailedAttempt($file) {
    $now = time();
    $data = ['fails' => []];
    if (file_exists($file)) {
        $parsed = json_decode((string)@file_get_contents($file), true);
        if (is_array($parsed['fails'] ?? null)) {
            $data['fails'] = array_values(array_filter($parsed['fails'], fn($t) => ($now - (int)$t) < 300));
        }
    }
    $data['fails'][] = $now;
    @file_put_contents($file, json_encode($data));
}

function clearRateLimit($file) {
    @unlink($file);
}

// 1. STORE USER LOGIN
if ($action === 'login') {
    $rlFile = checkRateLimit('store_login');
    $storeCode = strtoupper(trim((string)($body['storeCode'] ?? '')));
    $name = trim((string)($body['name'] ?? ''));
    $password = (string)($body['password'] ?? $body['pin'] ?? '');

    if ($name === '' || $password === '') {
        sendJson(['ok' => false, 'error' => 'Username and password are required.'], 400);
    }

    if ($storeCode === '') {
        // If only 1 store exists, allow omitting storeCode for convenience
        $allStores = $pdo->query('SELECT * FROM `stores` LIMIT 2')->fetchAll();
        if (count($allStores) === 1) {
            $store = $allStores[0];
        } else {
            sendJson(['ok' => false, 'error' => 'Store Code is required (e.g. STORE01).'], 400);
        }
    } else {
        $stStmt = $pdo->prepare('SELECT * FROM `stores` WHERE UPPER(`store_code`) = :code LIMIT 1');
        $stStmt->execute([':code' => $storeCode]);
        $store = $stStmt->fetch();
    }

    if (!$store) {
        recordFailedAttempt($rlFile);
        sendJson(['ok' => false, 'error' => 'Store not found. Check your Store Code.'], 404);
    }

    [$active, $msg] = isStoreSubscriptionActive($store);
    if (!$active) {
        sendJson(['ok' => false, 'code' => 'SUBSCRIPTION_INACTIVE', 'error' => $msg], 403);
    }

    $uStmt = $pdo->prepare('SELECT * FROM `users` WHERE `store_id` = :sid AND LOWER(`name`) = LOWER(:name) AND `role` = "admin" AND `is_active` = 1 LIMIT 1');
    $uStmt->execute([':sid' => $store['id'], ':name' => $name]);
    $user = $uStmt->fetch();

    if (!$user || !password_verify($password, (string)$user['password_hash'])) {
        recordFailedAttempt($rlFile);
        sendJson(['ok' => false, 'error' => 'Invalid username or password.'], 401);
    }

    clearRateLimit($rlFile);

    $token = signToken([
        'kind' => 'store_user',
        'storeId' => $store['id'],
        'userId' => $user['id'],
        'role' => $user['role'],
        'name' => $user['name'],
    ], $secret);

    sendJson([
        'ok' => true,
        'token' => $token,
        'store' => formatStorePublic($store),
        'user' => [
            'id' => $user['id'],
            'name' => $user['name'],
            'role' => $user['role'],
            'isActive' => (bool)$user['is_active'],
            'createdAt' => $user['created_at'] ?? '',
        ],
    ]);
}

// 2. CHANGE OWN PASSWORD (Logged-in Store User)
if ($action === 'change_password') {
    $auth = requireStoreAuth($config, $pdo);
    $current = (string)($body['currentPassword'] ?? '');
    $next = (string)($body['newPassword'] ?? '');
    if (strlen($next) < 4) {
        sendJson(['ok' => false, 'error' => 'New password must be at least 4 characters.'], 400);
    }

    $uStmt = $pdo->prepare('SELECT `password_hash` FROM `users` WHERE `store_id` = :sid AND `id` = :uid LIMIT 1');
    $uStmt->execute([':sid' => $auth['storeId'], ':uid' => $auth['userId']]);
    $row = $uStmt->fetch();
    if (!$row || !password_verify($current, (string)$row['password_hash'])) {
        sendJson(['ok' => false, 'error' => 'Current password is incorrect.'], 401);
    }

    $newHash = password_hash($next, PASSWORD_BCRYPT);
    $pdo->prepare('UPDATE `users` SET `password_hash` = :ph, `server_updated_at` = :ms WHERE `store_id` = :sid AND `id` = :uid')
        ->execute([':ph' => $newHash, ':ms' => serverNowMs(), ':sid' => $auth['storeId'], ':uid' => $auth['userId']]);

    sendJson(['ok' => true, 'message' => 'Password updated successfully.']);
}

// 3. SINGLE-ADMIN POLICY: Staff creation & reset are disabled per store
if ($action === 'create_staff' || $action === 'reset_staff_password') {
    sendJson(['ok' => false, 'error' => 'Each store supports only a single Admin account. Staff accounts are disabled.'], 403);
}

// 4. ADMIN OVERRIDE CHECK (For Cashier discount/delete/void approval)
if ($action === 'verify_admin') {
    $auth = requireStoreAuth($config, $pdo);
    $pass = (string)($body['password'] ?? '');
    $stmt = $pdo->prepare('SELECT `password_hash` FROM `users` WHERE `store_id` = :sid AND `role` = "admin" AND `is_active` = 1');
    $stmt->execute([':sid' => $auth['storeId']]);
    foreach ($stmt->fetchAll() as $row) {
        if (password_verify($pass, (string)$row['password_hash'])) {
            sendJson(['ok' => true]);
        }
    }
    sendJson(['ok' => false, 'error' => 'Invalid Admin password.'], 401);
}

// 5. SUPER ADMIN LOGIN (Strict Isolation: No access to any store's business data)
if ($action === 'super_login') {
    $rlFile = checkRateLimit('super_login');
    $username = trim((string)($body['username'] ?? ''));
    $password = (string)($body['password'] ?? '');

    if ($username === '' || $password === '') {
        sendJson(['ok' => false, 'error' => 'Super Admin username and password required.'], 400);
    }

    $cnt = (int)($pdo->query('SELECT COUNT(*) AS cnt FROM `super_admins`')->fetch()['cnt'] ?? 0);
    if ($cnt === 0) {
        $bootUser = (string)($config['super_admin_user'] ?? 'superadmin');
        $bootPass = (string)($config['super_admin_pass'] ?? 'SuperAdmin@123');
        if (strcasecmp($username, $bootUser) === 0 && hash_equals($bootPass, $password)) {
            $nowIso = gmdate('c');
            $pdo->prepare('INSERT INTO `super_admins` (`id`, `username`, `password_hash`, `created_at`, `updated_at`) VALUES (:id, :u, :ph, :ca, :ua)')
                ->execute([
                    ':id' => 'sa_1',
                    ':u' => $bootUser,
                    ':ph' => password_hash($bootPass, PASSWORD_BCRYPT),
                    ':ca' => $nowIso,
                    ':ua' => $nowIso,
                ]);
        }
    }

    $stmt = $pdo->prepare('SELECT * FROM `super_admins` WHERE LOWER(`username`) = LOWER(:u) LIMIT 1');
    $stmt->execute([':u' => $username]);
    $sa = $stmt->fetch();

    if (!$sa || !password_verify($password, (string)$sa['password_hash'])) {
        recordFailedAttempt($rlFile);
        sendJson(['ok' => false, 'error' => 'Invalid Super Admin credentials.'], 401);
    }

    clearRateLimit($rlFile);
    $token = signToken([
        'kind' => 'super_admin',
        'superAdminId' => $sa['id'],
        'username' => $sa['username'],
    ], $secret, 86400 * 7);

    sendJson([
        'ok' => true,
        'token' => $token,
        'superAdmin' => ['id' => $sa['id'], 'username' => $sa['username']],
    ]);
}

// 6. SUPER ADMIN CHANGE OWN PASSWORD
if ($action === 'super_change_password') {
    $sa = requireSuperAdminAuth($config, $pdo);
    $current = (string)($body['currentPassword'] ?? '');
    $next = (string)($body['newPassword'] ?? '');
    if (strlen($next) < 6) {
        sendJson(['ok' => false, 'error' => 'Super Admin password must be at least 6 characters.'], 400);
    }

    $row = $pdo->prepare('SELECT `password_hash` FROM `super_admins` WHERE `id` = :id');
    $row->execute([':id' => $sa['id']]);
    $rec = $row->fetch();
    if (!$rec || !password_verify($current, (string)$rec['password_hash'])) {
        sendJson(['ok' => false, 'error' => 'Current Super Admin password is incorrect.'], 401);
    }

    $pdo->prepare('UPDATE `super_admins` SET `password_hash` = :ph, `updated_at` = :ua WHERE `id` = :id')
        ->execute([':ph' => password_hash($next, PASSWORD_BCRYPT), ':ua' => gmdate('c'), ':id' => $sa['id']]);

    sendJson(['ok' => true, 'message' => 'Super Admin password updated successfully.']);
}

sendJson(['ok' => false, 'error' => 'Unknown auth action.'], 400);
