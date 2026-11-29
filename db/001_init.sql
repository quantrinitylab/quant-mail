-- QuantMail isolated PostgreSQL schema (ADR-001)
-- Covers: encrypted multi-account sync, RFC 5322 threads/messages, learned
-- smart-inbox overrides, drafts, scheduled sends, API keys, domains, webhooks,
-- suppressions, delivery logs, and unsubscribe state.
--
-- The built-in SQLite store (src/sqlite-store.ts) mirrors these tables with
-- SQLite types; keep both schemas in sync when the model changes.

CREATE SCHEMA IF NOT EXISTS quant_mail;

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  handle TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_email ON quant_mail.users(email);
CREATE INDEX IF NOT EXISTS idx_users_handle ON quant_mail.users(handle);

-- ---------------------------------------------------------------------------
-- Auth verifications
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.auth_verifications (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code TEXT NOT NULL,
  verification_token TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_verifications_email ON quant_mail.auth_verifications(email);
CREATE INDEX IF NOT EXISTS idx_auth_verifications_token ON quant_mail.auth_verifications(verification_token);

-- ---------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.accounts (
  account_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  encrypted_credentials_json JSONB NOT NULL,
  aliases_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'CONNECTED',
  sync_cursor_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, email)
);
CREATE INDEX IF NOT EXISTS idx_mail_accounts_owner ON quant_mail.accounts(owner_id);

ALTER TABLE quant_mail.accounts ADD COLUMN IF NOT EXISTS aliases_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quant_mail.accounts ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'CONNECTED';
ALTER TABLE quant_mail.accounts ADD COLUMN IF NOT EXISTS sync_cursor_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE quant_mail.accounts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- ---------------------------------------------------------------------------
-- Threads
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.threads (
  thread_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  account_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject TEXT NOT NULL,
  snippet TEXT NOT NULL DEFAULT '',
  participants_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  primary_sender TEXT NOT NULL,
  folder TEXT NOT NULL DEFAULT 'INBOX',
  previous_folder TEXT,
  category TEXT NOT NULL DEFAULT 'PRIMARY',
  focus TEXT NOT NULL DEFAULT 'FOCUSED',
  unread BOOLEAN NOT NULL DEFAULT TRUE,
  flagged BOOLEAN NOT NULL DEFAULT FALSE,
  snoozed_until TIMESTAMPTZ,
  highest_phishing_risk SMALLINT NOT NULL DEFAULT 0,
  phishing_verdict TEXT NOT NULL DEFAULT 'SAFE',
  message_count INTEGER NOT NULL DEFAULT 0,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mail_threads_owner_folder ON quant_mail.threads(owner_id, folder, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_mail_threads_owner_category ON quant_mail.threads(owner_id, category, last_message_at DESC);

ALTER TABLE quant_mail.threads ADD COLUMN IF NOT EXISTS account_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quant_mail.threads ADD COLUMN IF NOT EXISTS participants_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quant_mail.threads ADD COLUMN IF NOT EXISTS previous_folder TEXT;
ALTER TABLE quant_mail.threads ADD COLUMN IF NOT EXISTS message_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quant_mail.threads ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE quant_mail.threads ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- ---------------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES quant_mail.threads(thread_id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  rfc_message_id TEXT NOT NULL,
  in_reply_to TEXT,
  references_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  from_address TEXT NOT NULL,
  from_name TEXT,
  to_addresses JSONB NOT NULL,
  cc_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  reply_to_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  body_html TEXT,
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  phishing_signals_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  folder TEXT NOT NULL DEFAULT 'INBOX',
  category TEXT NOT NULL DEFAULT 'PRIMARY',
  focus TEXT NOT NULL DEFAULT 'FOCUSED',
  unread BOOLEAN NOT NULL DEFAULT TRUE,
  sent_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mail_messages_thread ON quant_mail.messages(thread_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_mail_messages_owner ON quant_mail.messages(owner_id, sent_at DESC);

ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS references_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS from_name TEXT;
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS cc_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS reply_to_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS phishing_signals_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS folder TEXT NOT NULL DEFAULT 'INBOX';
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'PRIMARY';
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS focus TEXT NOT NULL DEFAULT 'FOCUSED';
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS unread BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE quant_mail.messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- ---------------------------------------------------------------------------
-- Learned sender -> category overrides
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.sender_category_overrides (
  owner_id TEXT NOT NULL,
  sender_address TEXT NOT NULL,
  category TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'USER_MANUAL',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, sender_address)
);
ALTER TABLE quant_mail.sender_category_overrides ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'USER_MANUAL';

-- ---------------------------------------------------------------------------
-- Drafts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.drafts (
  draft_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  from_address TEXT NOT NULL,
  to_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  bcc_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  body_html TEXT,
  in_reply_to TEXT,
  references_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  thread_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mail_drafts_owner ON quant_mail.drafts(owner_id, updated_at DESC);

-- ---------------------------------------------------------------------------
-- Scheduled sends
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.scheduled_sends (
  job_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  from_address TEXT NOT NULL,
  to_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  bcc_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  body_html TEXT,
  in_reply_to TEXT,
  references_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  draft_id TEXT,
  approval_grant_id TEXT,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'SCHEDULED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  executed_at TIMESTAMPTZ,
  message_id TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_mail_scheduled_status ON quant_mail.scheduled_sends(status, scheduled_at);

-- ---------------------------------------------------------------------------
-- API keys (hashed, never store plaintext)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.api_keys (
  key_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mail_api_keys_owner ON quant_mail.api_keys(owner_id);

-- ---------------------------------------------------------------------------
-- Sending domains + DNS readiness
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.domains (
  domain_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  dkim_selector TEXT NOT NULL DEFAULT 'mox',
  dns_status TEXT NOT NULL DEFAULT 'UNKNOWN',
  dns_score INTEGER NOT NULL DEFAULT 0,
  dns_grade TEXT NOT NULL DEFAULT 'F',
  dns_report_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, domain)
);

-- ---------------------------------------------------------------------------
-- Webhooks + delivery attempts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.webhooks (
  webhook_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  account_id TEXT,
  url TEXT NOT NULL,
  secret TEXT NOT NULL DEFAULT '',
  events_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  failure_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_triggered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mail_webhooks_owner ON quant_mail.webhooks(owner_id);

CREATE TABLE IF NOT EXISTS quant_mail.webhook_deliveries (
  delivery_id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES quant_mail.webhooks(webhook_id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  status TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 1,
  request_body TEXT NOT NULL DEFAULT '',
  response_status INTEGER,
  response_body TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mail_webhook_deliveries_webhook ON quant_mail.webhook_deliveries(webhook_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Suppression list (mirrors mox per-account suppression semantics)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.suppressions (
  owner_id TEXT NOT NULL,
  email TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'manual-suppression',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, email)
);

-- ---------------------------------------------------------------------------
-- Outbound/inbound email log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.email_logs (
  log_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  account_id TEXT,
  direction TEXT NOT NULL,
  message_id TEXT,
  from_address TEXT NOT NULL DEFAULT '',
  to_addresses_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  provider TEXT,
  error TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mail_email_logs_owner ON quant_mail.email_logs(owner_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Unsubscribes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quant_mail.unsubscribes (
  owner_id TEXT NOT NULL,
  email TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'unsubscribed',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, email)
);
