<?php
/* FinAcctBook API settings. Copy this file to config.php (same folder) and fill it in.
   config.php holds your database password: never commit it or share it. The .htaccess in this folder blocks it from the web. */
return [
    // Database: from your host's control panel (Hostinger: Websites → Databases → MySQL Databases).
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'u123456789_turobook',
        'user' => 'u123456789_turobook',
        'pass' => 'CHANGE-ME',
    ],

    // Your site's address, no trailing slash. Used in emailed links and Stripe redirects.
    'site_url' => 'https://yourdomain.com',

    // Emails (confirm address, reset password) are sent with PHP mail(). Use a mailbox on your own domain as the sender,
    // or most providers will mark them as spam. 'log' writes them to the PHP error log instead of sending (for testing only).
    'mail_from'      => 'no-reply@yourdomain.com',
    'mail_from_name' => 'FinAcctBook',
    'mail_transport' => 'mail',

    // New accounts must click the link in their confirmation email before they can sign in. Admin access always requires it.
    'require_email_confirmation' => true,

    // 64 hexadecimal characters used to encrypt the Stripe keys saved from the Admin page. Generate one ONCE and keep it:
    //   php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
    // Changing it later makes saved Stripe keys unreadable (you would just enter them again).
    'app_key' => '',

    // true: payroll can only be changed by accounts whose subscription includes payroll (FinAcctBook admins always can).
    // Leave false until Stripe billing is set up.
    'enforce_plans' => false,

    // Optional: Stripe keys here instead of entering them on the Admin page. Keys saved from the Admin page take priority.
    'stripe_secret_key'     => '',
    'stripe_webhook_secret' => '',

    // How long a sign-in lasts.
    'session_days' => 30,
];
