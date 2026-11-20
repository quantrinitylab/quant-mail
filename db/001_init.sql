-- QuantMail Isolated PostgreSQL Schema (ADR-001)
-- Covers: Encrypted Multi-Account Sync, RFC 5322 Threads/Messages, Learned Smart Inbox Overrides, Scheduled Sends
CREATE SCHEMA IF NOT EXISTS quant_mail;

CREATE TABLE IF NOT EXISTS quant_mail.accounts (
  account_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  encrypted_credentials_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, email)
);

CREATE TABLE IF NOT EXISTS quant_mail.threads (
  thread_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  snippet TEXT NOT NULL DEFAULT '',
  primary_sender TEXT NOT NULL,
  folder TEXT NOT NULL DEFAULT 'INBOX',
  category TEXT NOT NULL DEFAULT 'PRIMARY',
  focus TEXT NOT NULL DEFAULT 'FOCUSED',
  unread BOOLEAN NOT NULL DEFAULT TRUE,
  flagged BOOLEAN NOT NULL DEFAULT FALSE,
  snoozed_until TIMESTAMPTZ,
  highest_phishing_risk SMALLINT NOT NULL DEFAULT 0,
  phishing_verdict TEXT NOT NULL DEFAULT 'SAFE',
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mail_threads_owner_folder ON quant_mail.threads(owner_id, folder, last_message_at DESC);

CREATE TABLE IF NOT EXISTS quant_mail.messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES quant_mail.threads(thread_id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  rfc_message_id TEXT NOT NULL,
  in_reply_to TEXT,
  from_address TEXT NOT NULL,
  to_addresses JSONB NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  body_html TEXT,
  sent_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quant_mail.sender_category_overrides (
  owner_id TEXT NOT NULL,
  sender_address TEXT NOT NULL,
  category TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, sender_address)
);
