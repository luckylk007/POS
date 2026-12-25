<?php
/**
 * Rename this file to config.php on Hostinger (inside public_html/api/config.php)
 * and fill in your Hostinger MySQL database details + secret keys.
 */

return [
    'db_host' => 'localhost',
    'db_name' => 'u123456789_omnipos',
    'db_user' => 'u123456789_posuser',
    'db_pass' => 'CHANGE_THIS_PASSWORD',

    // Long random secret used to sign per-user & Super Admin session tokens (keep private!)
    'jwt_secret' => 'CHANGE_THIS_TO_A_RANDOM_64_CHAR_SECRET_KEY',

    // Initial Super Admin account (hashed into `super_admins` table on first login; changeable inside Super Admin UI)
    'super_admin_user' => 'superadmin',
    'super_admin_pass' => 'SuperAdmin@123',

    // Set to your domain in production (e.g., 'https://pos.luckkycorner.in') or '*' during setup
    'allowed_origin' => '*',
];
