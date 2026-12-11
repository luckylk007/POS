<?php
/**
 * Rename this file to config.php on Hostinger (inside public_html/api/config.php)
 * and fill in your Hostinger MySQL database details + a strong Sync API Key.
 */

return [
    'db_host' => 'localhost',
    'db_name' => 'u123456789_omnipos',
    'db_user' => 'u123456789_posuser',
    'db_pass' => 'CHANGE_THIS_PASSWORD',

    // Create any strong random secret string (e.g., 32 chars) and enter the exact same key in OmniPOS Settings
    'api_key' => 'CHANGE_THIS_TO_A_LONG_SECRET_KEY',

    // Set to your domain in production (e.g., 'https://yourdomain.com') or '*' during setup
    'allowed_origin' => '*',
];
