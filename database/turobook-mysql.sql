-- FinAcctBook: MySQL / MariaDB database
-- Import this file in phpMyAdmin (Import tab) or with:  mysql -u USER -p DATABASE < turobook-mysql.sql
-- Works on MySQL 5.7+ and MariaDB 10.3+ (Hostinger, cPanel and most shared hosts).
-- It only creates tables; it never drops anything, so importing it twice is harmless.
-- The PHP API in /api reads and writes these tables. The browser never talks to the database directly.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- People who can sign in. Passwords are stored as bcrypt/argon hashes made by PHP's password_hash(), never in plain text.
CREATE TABLE IF NOT EXISTS turobook_users (
  id                CHAR(36)     NOT NULL,
  email             VARCHAR(254) NOT NULL,
  password_hash     VARCHAR(255) NOT NULL,
  email_verified_at DATETIME     NULL,
  business_name     VARCHAR(120) NULL,
  owner_name        VARCHAR(120) NULL,
  intended_plan     VARCHAR(20)  NULL,          -- plan chosen on the sign-up page: only a hint, it never grants access
  intended_interval VARCHAR(10)  NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_sign_in_at   DATETIME     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY turobook_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Signed-in browser sessions. Only a SHA-256 hash of the cookie value is stored.
CREATE TABLE IF NOT EXISTS turobook_sessions (
  token_hash   CHAR(64)     NOT NULL,
  user_id      CHAR(36)     NOT NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at   DATETIME     NOT NULL,
  ip           VARCHAR(45)  NULL,
  user_agent   VARCHAR(255) NULL,
  PRIMARY KEY (token_hash),
  KEY turobook_sessions_user (user_id),
  KEY turobook_sessions_expires (expires_at),
  CONSTRAINT turobook_sessions_user_fk FOREIGN KEY (user_id) REFERENCES turobook_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One-time links sent by email: confirm an email address, or reset a password. Only a hash of the token is stored.
CREATE TABLE IF NOT EXISTS turobook_tokens (
  token_hash   CHAR(64)    NOT NULL,
  user_id      CHAR(36)    NOT NULL,
  purpose      VARCHAR(16) NOT NULL,              -- 'verify' or 'reset'
  expires_at   DATETIME    NOT NULL,
  used_at      DATETIME    NULL,
  created_at   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (token_hash),
  KEY turobook_tokens_user (user_id, purpose),
  CONSTRAINT turobook_tokens_user_fk FOREIGN KEY (user_id) REFERENCES turobook_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Each account's books: the whole workspace as JSON (the same shape the app keeps in the browser), one row per account.
CREATE TABLE IF NOT EXISTS turobook_workspaces (
  owner        CHAR(36)  NOT NULL,
  data         LONGTEXT  NULL,                    -- JSON: transactions, journals, vehicles, customers, payroll, ...
  profile      TEXT      NULL,                    -- JSON: business name, owner, currency, country, fiscal year
  updated_at   DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (owner),
  CONSTRAINT turobook_workspaces_owner_fk FOREIGN KEY (owner) REFERENCES turobook_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- FinAcctBook admins, by email. An account on this list gets the Admin page once its email is confirmed.
CREATE TABLE IF NOT EXISTS turobook_admins (
  email        VARCHAR(254) NOT NULL,
  added_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT IGNORE INTO turobook_admins (email) VALUES ('abahvictor760@gmail.com');

-- Landing page "keep me posted" sign-ups. Anyone may add one; only admins can read them.
CREATE TABLE IF NOT EXISTS turobook_leads (
  id           CHAR(36)     NOT NULL,
  email        VARCHAR(254) NOT NULL,
  name         VARCHAR(120) NULL,
  vehicles     VARCHAR(10)  NULL,
  plan         VARCHAR(20)  NOT NULL DEFAULT 'accounting',
  source       VARCHAR(20)  NOT NULL DEFAULT 'landing',
  status       VARCHAR(12)  NOT NULL DEFAULT 'New',
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY turobook_leads_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What each account pays for. Written only by the Stripe webhook (api/ billing/webhook); people can read their own row.
CREATE TABLE IF NOT EXISTS turobook_subscriptions (
  owner                  CHAR(36)    NOT NULL,
  plan                   VARCHAR(20) NULL,        -- 'accounting' or 'payroll'
  status                 VARCHAR(20) NOT NULL DEFAULT 'none',
  billing_interval       VARCHAR(10) NULL,        -- 'monthly' or 'yearly'
  stripe_customer_id     VARCHAR(64) NULL,
  stripe_subscription_id VARCHAR(64) NULL,
  trial_end              DATETIME    NULL,
  current_period_end     DATETIME    NULL,
  cancel_at_period_end   TINYINT(1)  NOT NULL DEFAULT 0,
  event_at               DATETIME    NOT NULL DEFAULT '1970-01-01 00:00:00',
  updated_at             DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (owner),
  UNIQUE KEY turobook_subscriptions_customer (stripe_customer_id),
  UNIQUE KEY turobook_subscriptions_sub (stripe_subscription_id),
  CONSTRAINT turobook_subscriptions_owner_fk FOREIGN KEY (owner) REFERENCES turobook_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Stripe setup made from the Admin page. Secret values (the Stripe secret key, the webhook signing secret) are encrypted
-- by the API with the app_key from api/config.php before they are stored here; the rest are plain Stripe ids.
CREATE TABLE IF NOT EXISTS turobook_settings (
  name         VARCHAR(64) NOT NULL,
  value        TEXT        NOT NULL,
  is_secret    TINYINT(1)  NOT NULL DEFAULT 0,
  updated_at   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Brute-force protection: recent attempts per IP (and per email for sign-in). Old rows are cleaned up by the API.
CREATE TABLE IF NOT EXISTS turobook_rate_limits (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  bucket       VARCHAR(120)    NOT NULL,
  at           DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY turobook_rate_limits_bucket (bucket, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
