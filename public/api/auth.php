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

    // Bootstrap first default store if stores table is completely empty
    $storeCnt = (int)($pdo->query('SELECT COUNT(*) AS cnt FROM `stores`')->fetch()['cnt'] ?? 0);
    if ($storeCnt === 0 && ($storeCode === '' || $storeCode === 'LC001') && strcasecmp($name, 'LC digital solutions') === 0 && hash_equals('12312345', $password)) {
        $nowIso = gmdate('c');
        $today = gmdate('Y-m-d');
        $oneYear = gmdate('Y-m-d', strtotime('+1 year'));
        $storeId = 'store_lc001';
        $userId = 'usr_lc_admin';
        $hash = password_hash('12312345', PASSWORD_BCRYPT);
        $nowMs = serverNowMs();

        $pdo->prepare(
            'INSERT INTO `stores` (`id`, `store_code`, `store_name`, `owner_name`, `plan_name`, `status`, `subscription_start`, `subscription_expires_at`, `created_at`, `updated_at`)
             VALUES (:id, :code, :sname, :oname, :plan, :st, :sstart, :sexp, :ca, :ua)'
        )->execute([
            ':id' => $storeId,
            ':code' => 'LC001',
            ':sname' => 'LC digital solutions',
            ':oname' => 'LC digital solutions',
            ':plan' => 'Yearly',
            ':st' => 'active',
            ':sstart' => $today,
            ':sexp' => $oneYear,
            ':ca' => $nowIso,
            ':ua' => $nowIso,
        ]);

        $pdo->prepare(
            'INSERT INTO `users` (`store_id`, `id`, `name`, `role`, `password_hash`, `is_active`, `created_at`, `server_updated_at`)
             VALUES (:sid, :uid, :uname, :role, :ph, 1, :ca, :ms)'
        )->execute([
            ':sid' => $storeId,
            ':uid' => $userId,
            ':uname' => 'LC digital solutions',
            ':role' => 'admin',
            ':ph' => $hash,
            ':ca' => $nowIso,
            ':ms' => $nowMs,
        ]);
    }

    if ($storeCode === '') {
        // If only 1 store exists, allow omitting storeCode for convenience
        $allStores = $pdo->query('SELECT * FROM `stores` LIMIT 2')->fetchAll();
        if (count($allStores) === 1) {
            $store = $allStores[0];
        } else {
            sendJson(['ok' => false, 'error' => 'Store Code is required (e.g. LC001).'], 400);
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

    $uStmt = $pdo->prepare('SELECT * FROM `users` WHERE `store_id` = :sid AND LOWER(`name`) = LOWER(:name) AND `is_active` = 1 LIMIT 1');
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

// 3. STORE ADMIN: CREATE STAFF OR RESET STAFF PASSWORD
if ($action === 'create_staff') {
    $auth = requireStoreAuth($config, $pdo);
    if ($auth['role'] !== 'admin') {
        sendJson(['ok' => false, 'error' => 'Only Store Admin can create staff accounts.'], 403);
    }
    $id = trim((string)($body['id'] ?? ''));
    $name = trim((string)($body['name'] ?? ''));
    $role = ($body['role'] ?? 'cashier') === 'admin' ? 'admin' : 'cashier';
    $pass = (string)($body['password'] ?? '');
    if ($id === '' || $name === '' || strlen($pass) < 4) {
        sendJson(['ok' => false, 'error' => 'Valid name and password (4+ chars) required.'], 400);
    }

    $nowIso = gmdate('c');
    $nowMs = serverNowMs();
    $hash = password_hash($pass, PASSWORD_BCRYPT);

    $pdo->prepare(
        'INSERT INTO `users` (`store_id`, `id`, `name`, `role`, `password_hash`, `is_active`, `created_at`, `server_updated_at`)
         VALUES (:sid, :uid, :uname, :role, :ph, 1, :ca, :ms)
         ON DUPLICATE KEY UPDATE `name` = VALUES(`name`), `role` = VALUES(`role`), `password_hash` = VALUES(`password_hash`), `server_updated_at` = VALUES(`server_updated_at`)'
    )->execute([
        ':sid' => $auth['storeId'],
        ':uid' => $id,
        ':uname' => $name,
        ':role' => $role,
        ':ph' => $hash,
        ':ca' => $nowIso,
        ':ms' => $nowMs,
    ]);

    sendJson([
        'ok' => true,
        'user' => ['id' => $id, 'name' => $name, 'role' => $role, 'isActive' => true, 'createdAt' => $nowIso],
    ]);
}

if ($action === 'reset_staff_password') {
    $auth = requireStoreAuth($config, $pdo);
    if ($auth['role'] !== 'admin') {
        sendJson(['ok' => false, 'error' => 'Only Store Admin can reset staff passwords.'], 403);
    }
    $targetUserId = trim((string)($body['targetUserId'] ?? ''));
    $next = (string)($body['newPassword'] ?? '');
    if ($targetUserId === '' || strlen($next) < 4) {
        sendJson(['ok' => false, 'error' => 'Target user and password (4+ chars) required.'], 400);
    }

    $hash = password_hash($next, PASSWORD_BCRYPT);
    $stmt = $pdo->prepare('UPDATE `users` SET `password_hash` = :ph, `server_updated_at` = :ms WHERE `store_id` = :sid AND `id` = :uid');
    $stmt->execute([':ph' => $hash, ':ms' => serverNowMs(), ':sid' => $auth['storeId'], ':uid' => $targetUserId]);
    if ($stmt->rowCount() === 0) {
        sendJson(['ok' => false, 'error' => 'Staff user not found in your store.'], 404);
    }
    sendJson(['ok' => true, 'message' => 'Staff password reset successfully.']);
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
