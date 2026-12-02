> SUPERSEDED by DESIGN.md (2026-12-02). Kept for history; its mismatch table is wrong.

# QuantMail Notion-Mail parity checklist

Tracked file. The reference PNGs under `.mobbin-ref/` stay local-only (gitignored). Text inside reference images is design reference only. QuantMail branding everywhere: no Notion logos, trademarks or illustrations. The web flow `add-to-notion` is implemented as a QuantMail "Save" label action.

Regenerate rows with `python gen_parity.py` (kept in the coordinator temp dir). Existing Status, Screenshot and Notes cells are preserved.

Canonical iOS slugs: `disconnecting-address` and `giving-feedback`. The older duplicates `disconnect-address` and `feedback` in `notion-ios/` are ignored.

## Status legend

- `TODO`: not implemented or not checked.
- `BUILT`: implemented and type-checked, not yet live-tested.
- `PASS`: live-tested on the deployed build against the real backend; screenshot recorded beside the reference.
- `FAIL`: live-tested and differs or a button does not work; Notes says what.
- `BLOCKED(user)`: needs a user-only item (relay creds, OAuth creds, CI secret). Notes names it.

Live-test targets: web = Playwright against the deployed web app; mobile = Android emulator `Medium_Phone_API_36.0` running the Expo app against `https://api.quantmail.in`.

## File ownership

| Owner | Files |
|---|---|
| Root (coordinator) | builds, commits, deploys, `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`, `.gitignore`, this file, dependency installs, `apps/web/src/lib/api.ts`, `apps/mobile/src/lib/api-client.ts` |
| Backend A | `src/server.ts`, new `src/user-data-store.ts`, route tests in `tests/` (new files) |
| Backend B | `src/smart-inbox.ts`, `src/multi-account-sync.ts`, `src/sovereign-mail-engine.ts`, `src/mox-adapter.ts`, `src/sqlite-store.ts`, their tests |
| W-Compose | `ComposeModal.tsx`, `TemplatesModal.tsx`, `styles/compose.css`, new `lib/api-compose.ts` |
| W-Thread | `ThreadView.tsx`, `styles/thread.css`, new `lib/api-thread.ts` |
| W-Mail | `MailApp.tsx`, `MailList.tsx`, `CommandPalette.tsx`, `styles/mail.css`, new `lib/api-mail.ts` |
| W-Settings | `SettingsModal.tsx`, `OnboardingModal.tsx`, new `AccountSwitcher.tsx`, `styles/settings.css`, new `lib/api-settings.ts` |
| M1 | `screens/ComposeScreen.tsx`, `components/compose/*`, `navigation/index.tsx`, `types/index.ts`, new `lib/api-compose.ts` |
| M2 | `screens/InboxScreen.tsx`, `screens/ThreadScreen.tsx`, `components/ThreadCard.tsx`, `components/FolderDrawer.tsx`, `components/CategoryChips.tsx`, new `lib/api-mail.ts` |
| M3 | `screens/SettingsScreen.tsx`, `screens/SearchScreen.tsx`, `screens/AccountScreen.tsx`, `screens/OnboardingScreen.tsx`, `components/settings/*`, new `theme/ThemeProvider.tsx`, new `lib/api-settings.ts` |

Shared request helpers: web `request<T>(path, {method, body, ownerOverride})` exported from `apps/web/src/lib/api.ts`; mobile `apiClient.call<T>(endpoint, {method, body, params})` on `ApiClient`.

## Backend API contract

All routes need a bearer session unless marked public. `/api/v1/*` aliases `/v1/*`. Errors use the existing envelope `{ error: { code, message } }`. Owner scope comes from the session (existing `ownerId` behavior).

### Labels and auto-labels
- `GET /v1/labels` → `{ labels: Label[] }`. `Label = { id, name, color, icon?, rules?: LabelRule[], createdAt }`.
- `POST /v1/labels` `{ name, color?, icon?, rules? }` → `{ label }`. `PATCH /v1/labels/:id`, `DELETE /v1/labels/:id`.
- `LabelRule = { field: 'from'|'to'|'subject'|'body', op: 'contains'|'equals'|'domain', value }`. Rules apply on ingest (auto-label).
- `POST /v1/mail/threads/:id/labels` `{ add?: string[], remove?: string[] }` (label ids) → `{ thread }`.

### Views (saved filters and categories)
- `GET /v1/views` → `{ views: View[] }`. `View = { id, name, icon?, filters: ThreadFilters, groupBy?: 'none'|'date'|'sender'|'label', sort?: 'newest'|'oldest', position }`.
- `POST /v1/views`, `PATCH /v1/views/:id` (rename, filters, groupBy, position), `DELETE /v1/views/:id`.

### Thread listing and state
- `GET /v1/mail/threads` accepts `q` (subject, snippet, body, participants), `folder`, `label`, `from`, `unread=true`, `hasAttachment=true`, `limit`, `offset`. Threads include `labels: string[]` and `hasAttachments: boolean`.
- `POST /v1/mail/threads/:id/move` `{ folder: 'INBOX'|'ARCHIVE'|'TRASH'|'SPAM' }`.
- `PATCH /v1/mail/threads/:id` `{ unread?, flagged? }`.
- `POST /v1/mail/threads/:id/snooze` `{ until }` (existing snooze; reminder flow).
- `POST /v1/mail/threads/:id/report` `{ reason: 'phishing'|'spam'|'other', note? }` → moves to SPAM.
- `POST /v1/blocked-senders` `{ address }`, `DELETE /v1/blocked-senders/:address`, `GET /v1/blocked-senders`. Future inbound from a blocked sender lands in SPAM.

### Send and drafts
- `POST /v1/mail/send` accepts `attachments: Array<{ filename, contentType, sizeBytes, contentBase64 }>` (total cap 20 MB, 413 when exceeded), `scheduledAt?`, `undoSendSeconds?` (0–30). With `undoSendSeconds > 0` the response is `{ status: 'pending', jobId, sendAt }`; cancel through the existing scheduled-send delete route. Attachments are encoded as MIME parts for immediate, scheduled and undo-held sends. External accounts send through their own SMTP.
- Drafts: create and update accept `attachments`; `GET /v1/mail/drafts/:id` returns one draft for Compose resume (`draftId`).

### Accounts
- `POST /v1/accounts` adds an external mailbox (Gmail, Outlook, any IMAP+SMTP with app password). `POST /v1/accounts/test` checks IMAP and SMTP login without saving → `{ imap: {ok, error?}, smtp: {ok, error?} }`.
- `POST /v1/accounts/:id/resume` re-enables a paused or errored account and triggers a sync.
- Signup creates only `@quantmail.in` addresses; external providers are added as linked accounts. OAuth is BLOCKED(user) until Google/Microsoft client credentials exist.

### User data
- `GET /v1/prefs` → `{ prefs }`; `PUT /v1/prefs` `{ prefs }` (JSON object under 32 KB, shallow-merged). Keys: `theme: 'system'|'light'|'dark'`, `highContrast`, `language`, `hideSignatures`, `sidebarHidden`, `hoverActions: string[]`, `swipeActions: { left: string[], right: string[] }`, `undoSendSeconds`, `notifications: { enabled, mode, senders: string[] }`, `shortcuts`.
- `POST /v1/feedback` `{ message, category?, rating? }` → `{ id }`. Stored server-side.
- `POST /v1/auth/logout` revokes the current token (denylist checked on every authed request).
- `GET /v1/announcements` → active, not dismissed. `POST /v1/announcements/:id/dismiss`.
- `GET /v1/contacts?q=` → `{ contacts: Array<{ email, name?, lastContactedAt, count }> }` built from thread participants.
- `GET /v1/export` → JSON download of threads, messages, labels, views, prefs, templates.
- `POST /v1/support/chat` `{ message }` → `{ reply }` (rule-based FAQ answers; no external AI dependency).
- `GET /v1/referrals` → `{ code, invited: number }`; `POST /v1/referrals/invite` `{ email }` sends an invite through the normal send path.
- `POST /v1/push/devices` `{ token, platform }`, `DELETE /v1/push/devices/:token` (Expo push).
- Snippets reuse `/v1/templates` with an added `icon` field. Calendar availabilities are client-side.

Totals: web 211 screens / 45 flows; iOS+Android 127 screens / 31 flows.

## Web (reference: Notion Mail web)

| Platform | Flow | Screen | Owner | Implementation | Endpoint | Reference | Status | Screenshot | Notes |
|---|---|---|---|---|---|---|---|---|---|
| web | add-to-notion | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/labels (Save label) | `.mobbin-ref/notion-web/add-to-notion-01.png` | TODO |  |  |
| web | add-to-notion | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/labels (Save label) | `.mobbin-ref/notion-web/add-to-notion-02.png` | TODO |  |  |
| web | add-to-notion | 03 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/labels (Save label) | `.mobbin-ref/notion-web/add-to-notion-03.png` | TODO |  |  |
| web | add-to-notion | 04 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/labels (Save label) | `.mobbin-ref/notion-web/add-to-notion-04.png` | TODO |  |  |
| web | add-to-notion | 05 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/labels (Save label) | `.mobbin-ref/notion-web/add-to-notion-05.png` | TODO |  |  |
| web | add-to-notion | 06 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/labels (Save label) | `.mobbin-ref/notion-web/add-to-notion-06.png` | TODO |  |  |
| web | adding-availabilities | 01 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | client-side (calendar slots inserted into body) | `.mobbin-ref/notion-web/adding-availabilities-01.png` | TODO |  |  |
| web | adding-availabilities | 02 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | client-side (calendar slots inserted into body) | `.mobbin-ref/notion-web/adding-availabilities-02.png` | TODO |  |  |
| web | adding-availabilities | 03 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | client-side (calendar slots inserted into body) | `.mobbin-ref/notion-web/adding-availabilities-03.png` | TODO |  |  |
| web | adding-availabilities | 04 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | client-side (calendar slots inserted into body) | `.mobbin-ref/notion-web/adding-availabilities-04.png` | TODO |  |  |
| web | adding-availabilities | 05 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | client-side (calendar slots inserted into body) | `.mobbin-ref/notion-web/adding-availabilities-05.png` | TODO |  |  |
| web | adding-hyperlink | 01 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/adding-hyperlink-01.png` | TODO |  |  |
| web | adding-hyperlink | 02 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/adding-hyperlink-02.png` | TODO |  |  |
| web | adding-hyperlink | 03 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/adding-hyperlink-03.png` | TODO |  |  |
| web | adding-hyperlink | 04 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/adding-hyperlink-04.png` | TODO |  |  |
| web | adding-labels | 01 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-web/adding-labels-01.png` | TODO |  |  |
| web | adding-labels | 02 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-web/adding-labels-02.png` | TODO |  |  |
| web | adding-labels | 03 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-web/adding-labels-03.png` | TODO |  |  |
| web | adding-labels | 04 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-web/adding-labels-04.png` | TODO |  |  |
| web | adding-labels | 05 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-web/adding-labels-05.png` | TODO |  |  |
| web | adding-labels | 06 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-web/adding-labels-06.png` | TODO |  |  |
| web | adding-snippet | 01 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-01.png` | TODO |  |  |
| web | adding-snippet | 02 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-02.png` | TODO |  |  |
| web | adding-snippet | 03 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-03.png` | TODO |  |  |
| web | adding-snippet | 04 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-04.png` | TODO |  |  |
| web | adding-snippet | 05 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-05.png` | TODO |  |  |
| web | adding-snippet | 06 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-06.png` | TODO |  |  |
| web | adding-snippet | 07 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-07.png` | TODO |  |  |
| web | adding-snippet | 08 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-08.png` | TODO |  |  |
| web | adding-snippet | 09 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-09.png` | TODO |  |  |
| web | adding-snippet | 10 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | GET/POST /v1/templates | `.mobbin-ref/notion-web/adding-snippet-10.png` | TODO |  |  |
| web | archiving-thread | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/move {folder:ARCHIVE} | `.mobbin-ref/notion-web/archiving-thread-01.png` | TODO |  |  |
| web | archiving-thread | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/move {folder:ARCHIVE} | `.mobbin-ref/notion-web/archiving-thread-02.png` | TODO |  |  |
| web | auto-label | 01 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels (rules) + ingest policy | `.mobbin-ref/notion-web/auto-label-01.png` | TODO |  |  |
| web | auto-label | 02 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels (rules) + ingest policy | `.mobbin-ref/notion-web/auto-label-02.png` | TODO |  |  |
| web | auto-label | 03 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels (rules) + ingest policy | `.mobbin-ref/notion-web/auto-label-03.png` | TODO |  |  |
| web | auto-label | 04 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels (rules) + ingest policy | `.mobbin-ref/notion-web/auto-label-04.png` | TODO |  |  |
| web | auto-label | 05 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels (rules) + ingest policy | `.mobbin-ref/notion-web/auto-label-05.png` | TODO |  |  |
| web | auto-label | 06 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/POST /v1/labels (rules) + ingest policy | `.mobbin-ref/notion-web/auto-label-06.png` | TODO |  |  |
| web | blocking-sender | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST/DELETE /v1/blocked-senders | `.mobbin-ref/notion-web/blocking-sender-01.png` | TODO |  |  |
| web | blocking-sender | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST/DELETE /v1/blocked-senders | `.mobbin-ref/notion-web/blocking-sender-02.png` | TODO |  |  |
| web | blocking-sender | 03 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST/DELETE /v1/blocked-senders | `.mobbin-ref/notion-web/blocking-sender-03.png` | TODO |  |  |
| web | changing-language | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/changing-language-01.png` | TODO |  |  |
| web | changing-language | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/changing-language-02.png` | TODO |  |  |
| web | changing-language | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/changing-language-03.png` | TODO |  |  |
| web | changing-language | 04 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/changing-language-04.png` | TODO |  |  |
| web | connecting-email | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/accounts, POST /v1/accounts/test | `.mobbin-ref/notion-web/connecting-email-01.png` | TODO |  |  |
| web | connecting-email | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/accounts, POST /v1/accounts/test | `.mobbin-ref/notion-web/connecting-email-02.png` | TODO |  |  |
| web | connecting-email | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/accounts, POST /v1/accounts/test | `.mobbin-ref/notion-web/connecting-email-03.png` | TODO |  |  |
| web | connecting-email | 04 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/accounts, POST /v1/accounts/test | `.mobbin-ref/notion-web/connecting-email-04.png` | TODO |  |  |
| web | copying-link | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | client-side (clipboard deep link) | `.mobbin-ref/notion-web/copying-link-01.png` | TODO |  |  |
| web | copying-link | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | client-side (clipboard deep link) | `.mobbin-ref/notion-web/copying-link-02.png` | TODO |  |  |
| web | copying-link | 03 | W-Thread | `apps/web/src/components/ThreadView.tsx` | client-side (clipboard deep link) | `.mobbin-ref/notion-web/copying-link-03.png` | TODO |  |  |
| web | creating-view | 01 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-web/creating-view-01.png` | TODO |  |  |
| web | creating-view | 02 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-web/creating-view-02.png` | TODO |  |  |
| web | creating-view | 03 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-web/creating-view-03.png` | TODO |  |  |
| web | creating-view | 04 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-web/creating-view-04.png` | TODO |  |  |
| web | creating-view | 05 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-web/creating-view-05.png` | TODO |  |  |
| web | creating-view | 06 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-web/creating-view-06.png` | TODO |  |  |
| web | dark-mode | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-web/dark-mode-01.png` | TODO |  |  |
| web | dark-mode | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-web/dark-mode-02.png` | TODO |  |  |
| web | dark-mode | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-web/dark-mode-03.png` | TODO |  |  |
| web | dark-mode | 04 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-web/dark-mode-04.png` | TODO |  |  |
| web | dark-mode | 05 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-web/dark-mode-05.png` | TODO |  |  |
| web | deleting-draft | 01 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | DELETE /v1/mail/drafts/:id | `.mobbin-ref/notion-web/deleting-draft-01.png` | TODO |  |  |
| web | deleting-draft | 02 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | DELETE /v1/mail/drafts/:id | `.mobbin-ref/notion-web/deleting-draft-02.png` | TODO |  |  |
| web | deleting-draft | 03 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | DELETE /v1/mail/drafts/:id | `.mobbin-ref/notion-web/deleting-draft-03.png` | TODO |  |  |
| web | deleting-thread | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/move {folder:TRASH} | `.mobbin-ref/notion-web/deleting-thread-01.png` | TODO |  |  |
| web | deleting-thread | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/move {folder:TRASH} | `.mobbin-ref/notion-web/deleting-thread-02.png` | TODO |  |  |
| web | editing-snippet-icon | 01 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | PATCH /v1/templates/:id {icon} | `.mobbin-ref/notion-web/editing-snippet-icon-01.png` | TODO |  |  |
| web | editing-snippet-icon | 02 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | PATCH /v1/templates/:id {icon} | `.mobbin-ref/notion-web/editing-snippet-icon-02.png` | TODO |  |  |
| web | editing-snippet-icon | 03 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | PATCH /v1/templates/:id {icon} | `.mobbin-ref/notion-web/editing-snippet-icon-03.png` | TODO |  |  |
| web | editing-snippet-icon | 04 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | PATCH /v1/templates/:id {icon} | `.mobbin-ref/notion-web/editing-snippet-icon-04.png` | TODO |  |  |
| web | editing-snippet-icon | 05 | W-Compose | `apps/web/src/components/TemplatesModal.tsx` | PATCH /v1/templates/:id {icon} | `.mobbin-ref/notion-web/editing-snippet-icon-05.png` | TODO |  |  |
| web | editing-text-with-ai | 01 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/ai/* (existing AI endpoints) | `.mobbin-ref/notion-web/editing-text-with-ai-01.png` | TODO |  |  |
| web | editing-text-with-ai | 02 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/ai/* (existing AI endpoints) | `.mobbin-ref/notion-web/editing-text-with-ai-02.png` | TODO |  |  |
| web | editing-text-with-ai | 03 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/ai/* (existing AI endpoints) | `.mobbin-ref/notion-web/editing-text-with-ai-03.png` | TODO |  |  |
| web | editing-text-with-ai | 04 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/ai/* (existing AI endpoints) | `.mobbin-ref/notion-web/editing-text-with-ai-04.png` | TODO |  |  |
| web | editing-text-with-ai | 05 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/ai/* (existing AI endpoints) | `.mobbin-ref/notion-web/editing-text-with-ai-05.png` | TODO |  |  |
| web | editing-text-with-ai | 06 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/ai/* (existing AI endpoints) | `.mobbin-ref/notion-web/editing-text-with-ai-06.png` | TODO |  |  |
| web | editing-text-with-ai | 07 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/ai/* (existing AI endpoints) | `.mobbin-ref/notion-web/editing-text-with-ai-07.png` | TODO |  |  |
| web | exporting-data | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET /v1/export | `.mobbin-ref/notion-web/exporting-data-01.png` | TODO |  |  |
| web | exporting-data | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET /v1/export | `.mobbin-ref/notion-web/exporting-data-02.png` | TODO |  |  |
| web | exporting-data | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET /v1/export | `.mobbin-ref/notion-web/exporting-data-03.png` | TODO |  |  |
| web | filtering | 01 | W-Mail | `apps/web/src/components/MailList.tsx` | GET /v1/mail/threads?unread&from&label&hasAttachment | `.mobbin-ref/notion-web/filtering-01.png` | TODO |  |  |
| web | filtering | 02 | W-Mail | `apps/web/src/components/MailList.tsx` | GET /v1/mail/threads?unread&from&label&hasAttachment | `.mobbin-ref/notion-web/filtering-02.png` | TODO |  |  |
| web | filtering | 03 | W-Mail | `apps/web/src/components/MailList.tsx` | GET /v1/mail/threads?unread&from&label&hasAttachment | `.mobbin-ref/notion-web/filtering-03.png` | TODO |  |  |
| web | filtering | 04 | W-Mail | `apps/web/src/components/MailList.tsx` | GET /v1/mail/threads?unread&from&label&hasAttachment | `.mobbin-ref/notion-web/filtering-04.png` | TODO |  |  |
| web | filtering | 05 | W-Mail | `apps/web/src/components/MailList.tsx` | GET /v1/mail/threads?unread&from&label&hasAttachment | `.mobbin-ref/notion-web/filtering-05.png` | TODO |  |  |
| web | formatting-text | 01 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/formatting-text-01.png` | TODO |  |  |
| web | formatting-text | 02 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/formatting-text-02.png` | TODO |  |  |
| web | formatting-text | 03 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/formatting-text-03.png` | TODO |  |  |
| web | giving-feedback | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/feedback | `.mobbin-ref/notion-web/giving-feedback-01.png` | TODO |  |  |
| web | giving-feedback | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/feedback | `.mobbin-ref/notion-web/giving-feedback-02.png` | TODO |  |  |
| web | giving-feedback | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/feedback | `.mobbin-ref/notion-web/giving-feedback-03.png` | TODO |  |  |
| web | giving-feedback | 04 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/feedback | `.mobbin-ref/notion-web/giving-feedback-04.png` | TODO |  |  |
| web | grouping | 01 | W-Mail | `apps/web/src/components/MailList.tsx` | PATCH /v1/views/:id {groupBy} | `.mobbin-ref/notion-web/grouping-01.png` | TODO |  |  |
| web | grouping | 02 | W-Mail | `apps/web/src/components/MailList.tsx` | PATCH /v1/views/:id {groupBy} | `.mobbin-ref/notion-web/grouping-02.png` | TODO |  |  |
| web | grouping | 03 | W-Mail | `apps/web/src/components/MailList.tsx` | PATCH /v1/views/:id {groupBy} | `.mobbin-ref/notion-web/grouping-03.png` | TODO |  |  |
| web | grouping | 04 | W-Mail | `apps/web/src/components/MailList.tsx` | PATCH /v1/views/:id {groupBy} | `.mobbin-ref/notion-web/grouping-04.png` | TODO |  |  |
| web | grouping | 05 | W-Mail | `apps/web/src/components/MailList.tsx` | PATCH /v1/views/:id {groupBy} | `.mobbin-ref/notion-web/grouping-05.png` | TODO |  |  |
| web | hiding-sidebar | 01 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/PUT /v1/prefs {sidebarHidden} | `.mobbin-ref/notion-web/hiding-sidebar-01.png` | TODO |  |  |
| web | hiding-sidebar | 02 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/PUT /v1/prefs {sidebarHidden} | `.mobbin-ref/notion-web/hiding-sidebar-02.png` | TODO |  |  |
| web | hiding-sidebar | 03 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/PUT /v1/prefs {sidebarHidden} | `.mobbin-ref/notion-web/hiding-sidebar-03.png` | TODO |  |  |
| web | hiding-sidebar | 04 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET/PUT /v1/prefs {sidebarHidden} | `.mobbin-ref/notion-web/hiding-sidebar-04.png` | TODO |  |  |
| web | hiding-signatures | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {hideSignatures} | `.mobbin-ref/notion-web/hiding-signatures-01.png` | TODO |  |  |
| web | hiding-signatures | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {hideSignatures} | `.mobbin-ref/notion-web/hiding-signatures-02.png` | TODO |  |  |
| web | high-contrast | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {highContrast} | `.mobbin-ref/notion-web/high-contrast-01.png` | TODO |  |  |
| web | high-contrast | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {highContrast} | `.mobbin-ref/notion-web/high-contrast-02.png` | TODO |  |  |
| web | high-contrast | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs {highContrast} | `.mobbin-ref/notion-web/high-contrast-03.png` | TODO |  |  |
| web | hover-actions | 01 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/PUT /v1/prefs {hoverActions} | `.mobbin-ref/notion-web/hover-actions-01.png` | TODO |  |  |
| web | hover-actions | 02 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/PUT /v1/prefs {hoverActions} | `.mobbin-ref/notion-web/hover-actions-02.png` | TODO |  |  |
| web | hover-actions | 03 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/PUT /v1/prefs {hoverActions} | `.mobbin-ref/notion-web/hover-actions-03.png` | TODO |  |  |
| web | hover-actions | 04 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/PUT /v1/prefs {hoverActions} | `.mobbin-ref/notion-web/hover-actions-04.png` | TODO |  |  |
| web | hover-actions | 05 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/PUT /v1/prefs {hoverActions} | `.mobbin-ref/notion-web/hover-actions-05.png` | TODO |  |  |
| web | keyboard-shortcuts | 01 | W-Mail | `apps/web/src/components/CommandPalette.tsx` | GET/PUT /v1/prefs {shortcuts} | `.mobbin-ref/notion-web/keyboard-shortcuts-01.png` | TODO |  |  |
| web | keyboard-shortcuts | 02 | W-Mail | `apps/web/src/components/CommandPalette.tsx` | GET/PUT /v1/prefs {shortcuts} | `.mobbin-ref/notion-web/keyboard-shortcuts-02.png` | TODO |  |  |
| web | keyboard-shortcuts | 03 | W-Mail | `apps/web/src/components/CommandPalette.tsx` | GET/PUT /v1/prefs {shortcuts} | `.mobbin-ref/notion-web/keyboard-shortcuts-03.png` | TODO |  |  |
| web | mail | 01 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET /v1/mail/threads | `.mobbin-ref/notion-web/mail-01.png` | TODO |  |  |
| web | mail | 02 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET /v1/mail/threads | `.mobbin-ref/notion-web/mail-02.png` | TODO |  |  |
| web | mail | 03 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET /v1/mail/threads | `.mobbin-ref/notion-web/mail-03.png` | TODO |  |  |
| web | mail | 04 | W-Mail | `apps/web/src/components/MailApp.tsx` | GET /v1/mail/threads | `.mobbin-ref/notion-web/mail-04.png` | TODO |  |  |
| web | marking-spam | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/move {folder:SPAM} | `.mobbin-ref/notion-web/marking-spam-01.png` | TODO |  |  |
| web | marking-spam | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/move {folder:SPAM} | `.mobbin-ref/notion-web/marking-spam-02.png` | TODO |  |  |
| web | marking-spam | 03 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/move {folder:SPAM} | `.mobbin-ref/notion-web/marking-spam-03.png` | TODO |  |  |
| web | marking-spam | 04 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/move {folder:SPAM} | `.mobbin-ref/notion-web/marking-spam-04.png` | TODO |  |  |
| web | message-detail | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-web/message-detail-01.png` | TODO |  |  |
| web | message-detail | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-web/message-detail-02.png` | TODO |  |  |
| web | message-detail | 03 | W-Thread | `apps/web/src/components/ThreadView.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-web/message-detail-03.png` | TODO |  |  |
| web | message-detail | 04 | W-Thread | `apps/web/src/components/ThreadView.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-web/message-detail-04.png` | TODO |  |  |
| web | message-detail | 05 | W-Thread | `apps/web/src/components/ThreadView.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-web/message-detail-05.png` | TODO |  |  |
| web | onboarding | 01 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-01.png` | TODO |  |  |
| web | onboarding | 02 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-02.png` | TODO |  |  |
| web | onboarding | 03 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-03.png` | TODO |  |  |
| web | onboarding | 04 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-04.png` | TODO |  |  |
| web | onboarding | 05 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-05.png` | TODO |  |  |
| web | onboarding | 06 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-06.png` | TODO |  |  |
| web | onboarding | 07 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-07.png` | TODO |  |  |
| web | onboarding | 08 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-08.png` | TODO |  |  |
| web | onboarding | 09 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-09.png` | TODO |  |  |
| web | onboarding | 10 | W-Settings | `apps/web/src/components/OnboardingModal.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-web/onboarding-10.png` | TODO |  |  |
| web | refer-friends | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET /v1/referrals, POST /v1/referrals/invite | `.mobbin-ref/notion-web/refer-friends-01.png` | TODO |  |  |
| web | refer-friends | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET /v1/referrals, POST /v1/referrals/invite | `.mobbin-ref/notion-web/refer-friends-02.png` | TODO |  |  |
| web | refer-friends | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET /v1/referrals, POST /v1/referrals/invite | `.mobbin-ref/notion-web/refer-friends-03.png` | TODO |  |  |
| web | renaming-view | 01 | W-Mail | `apps/web/src/components/MailApp.tsx` | PATCH /v1/views/:id | `.mobbin-ref/notion-web/renaming-view-01.png` | TODO |  |  |
| web | renaming-view | 02 | W-Mail | `apps/web/src/components/MailApp.tsx` | PATCH /v1/views/:id | `.mobbin-ref/notion-web/renaming-view-02.png` | TODO |  |  |
| web | renaming-view | 03 | W-Mail | `apps/web/src/components/MailApp.tsx` | PATCH /v1/views/:id | `.mobbin-ref/notion-web/renaming-view-03.png` | TODO |  |  |
| web | renaming-view | 04 | W-Mail | `apps/web/src/components/MailApp.tsx` | PATCH /v1/views/:id | `.mobbin-ref/notion-web/renaming-view-04.png` | TODO |  |  |
| web | renaming-view | 05 | W-Mail | `apps/web/src/components/MailApp.tsx` | PATCH /v1/views/:id | `.mobbin-ref/notion-web/renaming-view-05.png` | TODO |  |  |
| web | renaming-view | 06 | W-Mail | `apps/web/src/components/MailApp.tsx` | PATCH /v1/views/:id | `.mobbin-ref/notion-web/renaming-view-06.png` | TODO |  |  |
| web | reordering-hover-actions | 01 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/PUT /v1/prefs {hoverActions} | `.mobbin-ref/notion-web/reordering-hover-actions-01.png` | TODO |  |  |
| web | reordering-hover-actions | 02 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/PUT /v1/prefs {hoverActions} | `.mobbin-ref/notion-web/reordering-hover-actions-02.png` | TODO |  |  |
| web | reordering-hover-actions | 03 | W-Mail | `apps/web/src/components/MailList.tsx` | GET/PUT /v1/prefs {hoverActions} | `.mobbin-ref/notion-web/reordering-hover-actions-03.png` | TODO |  |  |
| web | replying | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/send {inReplyTo} | `.mobbin-ref/notion-web/replying-01.png` | TODO |  |  |
| web | replying | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/send {inReplyTo} | `.mobbin-ref/notion-web/replying-02.png` | TODO |  |  |
| web | replying | 03 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/send {inReplyTo} | `.mobbin-ref/notion-web/replying-03.png` | TODO |  |  |
| web | replying | 04 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/send {inReplyTo} | `.mobbin-ref/notion-web/replying-04.png` | TODO |  |  |
| web | replying | 05 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/send {inReplyTo} | `.mobbin-ref/notion-web/replying-05.png` | TODO |  |  |
| web | reporting-message | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/report | `.mobbin-ref/notion-web/reporting-message-01.png` | TODO |  |  |
| web | reporting-message | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/report | `.mobbin-ref/notion-web/reporting-message-02.png` | TODO |  |  |
| web | saving-view | 01 | W-Mail | `apps/web/src/components/MailApp.tsx` | POST/PATCH /v1/views | `.mobbin-ref/notion-web/saving-view-01.png` | TODO |  |  |
| web | saving-view | 02 | W-Mail | `apps/web/src/components/MailApp.tsx` | POST/PATCH /v1/views | `.mobbin-ref/notion-web/saving-view-02.png` | TODO |  |  |
| web | saving-view | 03 | W-Mail | `apps/web/src/components/MailApp.tsx` | POST/PATCH /v1/views | `.mobbin-ref/notion-web/saving-view-03.png` | TODO |  |  |
| web | scheduling-message | 01 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-01.png` | TODO |  |  |
| web | scheduling-message | 02 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-02.png` | TODO |  |  |
| web | scheduling-message | 03 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-03.png` | TODO |  |  |
| web | scheduling-message | 04 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-04.png` | TODO |  |  |
| web | scheduling-message | 05 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-05.png` | TODO |  |  |
| web | scheduling-message | 06 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-06.png` | TODO |  |  |
| web | scheduling-message | 07 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-07.png` | TODO |  |  |
| web | scheduling-message | 08 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-08.png` | TODO |  |  |
| web | scheduling-message | 09 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-web/scheduling-message-09.png` | TODO |  |  |
| web | searching | 01 | W-Mail | `apps/web/src/components/CommandPalette.tsx` | GET /v1/mail/threads?q=, GET /v1/contacts?q= | `.mobbin-ref/notion-web/searching-01.png` | TODO |  |  |
| web | searching | 02 | W-Mail | `apps/web/src/components/CommandPalette.tsx` | GET /v1/mail/threads?q=, GET /v1/contacts?q= | `.mobbin-ref/notion-web/searching-02.png` | TODO |  |  |
| web | searching | 03 | W-Mail | `apps/web/src/components/CommandPalette.tsx` | GET /v1/mail/threads?q=, GET /v1/contacts?q= | `.mobbin-ref/notion-web/searching-03.png` | TODO |  |  |
| web | searching | 04 | W-Mail | `apps/web/src/components/CommandPalette.tsx` | GET /v1/mail/threads?q=, GET /v1/contacts?q= | `.mobbin-ref/notion-web/searching-04.png` | TODO |  |  |
| web | searching | 05 | W-Mail | `apps/web/src/components/CommandPalette.tsx` | GET /v1/mail/threads?q=, GET /v1/contacts?q= | `.mobbin-ref/notion-web/searching-05.png` | TODO |  |  |
| web | sending-a-message | 01 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-01.png` | TODO |  |  |
| web | sending-a-message | 02 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-02.png` | TODO |  |  |
| web | sending-a-message | 03 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-03.png` | TODO |  |  |
| web | sending-a-message | 04 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-04.png` | TODO |  |  |
| web | sending-a-message | 05 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-05.png` | TODO |  |  |
| web | sending-a-message | 06 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-06.png` | TODO |  |  |
| web | sending-a-message | 07 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-07.png` | TODO |  |  |
| web | sending-a-message | 08 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-08.png` | TODO |  |  |
| web | sending-a-message | 09 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-09.png` | TODO |  |  |
| web | sending-a-message | 10 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-10.png` | TODO |  |  |
| web | sending-a-message | 11 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-11.png` | TODO |  |  |
| web | sending-a-message | 12 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-web/sending-a-message-12.png` | TODO |  |  |
| web | setting-reminder | 01 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-web/setting-reminder-01.png` | TODO |  |  |
| web | setting-reminder | 02 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-web/setting-reminder-02.png` | TODO |  |  |
| web | setting-reminder | 03 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-web/setting-reminder-03.png` | TODO |  |  |
| web | setting-reminder | 04 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-web/setting-reminder-04.png` | TODO |  |  |
| web | setting-reminder | 05 | W-Thread | `apps/web/src/components/ThreadView.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-web/setting-reminder-05.png` | TODO |  |  |
| web | settings | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/settings-01.png` | TODO |  |  |
| web | settings | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/settings-02.png` | TODO |  |  |
| web | settings | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/settings-03.png` | TODO |  |  |
| web | settings | 04 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/settings-04.png` | TODO |  |  |
| web | settings | 05 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/settings-05.png` | TODO |  |  |
| web | settings | 06 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-web/settings-06.png` | TODO |  |  |
| web | support-chat | 01 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/support/chat | `.mobbin-ref/notion-web/support-chat-01.png` | TODO |  |  |
| web | support-chat | 02 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/support/chat | `.mobbin-ref/notion-web/support-chat-02.png` | TODO |  |  |
| web | support-chat | 03 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/support/chat | `.mobbin-ref/notion-web/support-chat-03.png` | TODO |  |  |
| web | support-chat | 04 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/support/chat | `.mobbin-ref/notion-web/support-chat-04.png` | TODO |  |  |
| web | support-chat | 05 | W-Settings | `apps/web/src/components/SettingsModal.tsx` | POST /v1/support/chat | `.mobbin-ref/notion-web/support-chat-05.png` | TODO |  |  |
| web | switching-accounts | 01 | W-Settings | `apps/web/src/components/AccountSwitcher.tsx` | GET /v1/accounts, POST /v1/accounts/:id/resume | `.mobbin-ref/notion-web/switching-accounts-01.png` | TODO |  |  |
| web | switching-accounts | 02 | W-Settings | `apps/web/src/components/AccountSwitcher.tsx` | GET /v1/accounts, POST /v1/accounts/:id/resume | `.mobbin-ref/notion-web/switching-accounts-02.png` | TODO |  |  |
| web | switching-accounts | 03 | W-Settings | `apps/web/src/components/AccountSwitcher.tsx` | GET /v1/accounts, POST /v1/accounts/:id/resume | `.mobbin-ref/notion-web/switching-accounts-03.png` | TODO |  |  |
| web | text-background-color | 01 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/text-background-color-01.png` | TODO |  |  |
| web | text-background-color | 02 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/text-background-color-02.png` | TODO |  |  |
| web | text-background-color | 03 | W-Compose | `apps/web/src/components/ComposeModal.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-web/text-background-color-03.png` | TODO |  |  |

## iOS + Android (reference: Notion Mail iOS)

| Platform | Flow | Screen | Owner | Implementation | Endpoint | Reference | Status | Screenshot | Notes |
|---|---|---|---|---|---|---|---|---|---|
| ios+android | adding-category | 01 | M2 | `apps/mobile/src/components/CategoryChips.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-ios/adding-category-01.png` | TODO |  |  |
| ios+android | adding-category | 02 | M2 | `apps/mobile/src/components/CategoryChips.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-ios/adding-category-02.png` | TODO |  |  |
| ios+android | adding-category | 03 | M2 | `apps/mobile/src/components/CategoryChips.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-ios/adding-category-03.png` | TODO |  |  |
| ios+android | adding-category | 04 | M2 | `apps/mobile/src/components/CategoryChips.tsx` | GET/POST /v1/views | `.mobbin-ref/notion-ios/adding-category-04.png` | TODO |  |  |
| ios+android | adding-label | 01 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-ios/adding-label-01.png` | TODO |  |  |
| ios+android | adding-label | 02 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-ios/adding-label-02.png` | TODO |  |  |
| ios+android | adding-label | 03 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-ios/adding-label-03.png` | TODO |  |  |
| ios+android | adding-label | 04 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-ios/adding-label-04.png` | TODO |  |  |
| ios+android | adding-label | 05 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-ios/adding-label-05.png` | TODO |  |  |
| ios+android | adding-label | 06 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-ios/adding-label-06.png` | TODO |  |  |
| ios+android | adding-label | 07 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET/POST /v1/labels, POST /v1/mail/threads/:id/labels | `.mobbin-ref/notion-ios/adding-label-07.png` | TODO |  |  |
| ios+android | adding-notification-sender | 01 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs {notifications.senders} | `.mobbin-ref/notion-ios/adding-notification-sender-01.png` | TODO |  |  |
| ios+android | adding-notification-sender | 02 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs {notifications.senders} | `.mobbin-ref/notion-ios/adding-notification-sender-02.png` | TODO |  |  |
| ios+android | adding-notification-sender | 03 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs {notifications.senders} | `.mobbin-ref/notion-ios/adding-notification-sender-03.png` | TODO |  |  |
| ios+android | adding-notification-sender | 04 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs {notifications.senders} | `.mobbin-ref/notion-ios/adding-notification-sender-04.png` | TODO |  |  |
| ios+android | adding-swipe-action | 01 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/adding-swipe-action-01.png` | TODO |  |  |
| ios+android | adding-swipe-action | 02 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/adding-swipe-action-02.png` | TODO |  |  |
| ios+android | adding-swipe-action | 03 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/adding-swipe-action-03.png` | TODO |  |  |
| ios+android | announcement | 01 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/announcements, POST /v1/announcements/:id/dismiss | `.mobbin-ref/notion-ios/announcement-01.png` | TODO |  |  |
| ios+android | announcement | 02 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/announcements, POST /v1/announcements/:id/dismiss | `.mobbin-ref/notion-ios/announcement-02.png` | TODO |  |  |
| ios+android | dark-mode | 01 | M3 | `apps/mobile/src/theme/ThemeProvider.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-ios/dark-mode-01.png` | TODO |  |  |
| ios+android | dark-mode | 02 | M3 | `apps/mobile/src/theme/ThemeProvider.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-ios/dark-mode-02.png` | TODO |  |  |
| ios+android | dark-mode | 03 | M3 | `apps/mobile/src/theme/ThemeProvider.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-ios/dark-mode-03.png` | TODO |  |  |
| ios+android | dark-mode | 04 | M3 | `apps/mobile/src/theme/ThemeProvider.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-ios/dark-mode-04.png` | TODO |  |  |
| ios+android | dark-mode | 05 | M3 | `apps/mobile/src/theme/ThemeProvider.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-ios/dark-mode-05.png` | TODO |  |  |
| ios+android | dark-mode | 06 | M3 | `apps/mobile/src/theme/ThemeProvider.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-ios/dark-mode-06.png` | TODO |  |  |
| ios+android | dark-mode | 07 | M3 | `apps/mobile/src/theme/ThemeProvider.tsx` | GET/PUT /v1/prefs {theme} | `.mobbin-ref/notion-ios/dark-mode-07.png` | TODO |  |  |
| ios+android | deleting-thread | 01 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/move {folder:TRASH} | `.mobbin-ref/notion-ios/deleting-thread-01.png` | TODO |  |  |
| ios+android | deleting-thread | 02 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/move {folder:TRASH} | `.mobbin-ref/notion-ios/deleting-thread-02.png` | TODO |  |  |
| ios+android | deleting-thread | 03 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/move {folder:TRASH} | `.mobbin-ref/notion-ios/deleting-thread-03.png` | TODO |  |  |
| ios+android | disconnecting-address | 01 | M3 | `apps/mobile/src/components/settings/DisconnectModal.tsx` | DELETE /v1/accounts/:id | `.mobbin-ref/notion-ios/disconnecting-address-01.png` | TODO |  |  |
| ios+android | disconnecting-address | 02 | M3 | `apps/mobile/src/components/settings/DisconnectModal.tsx` | DELETE /v1/accounts/:id | `.mobbin-ref/notion-ios/disconnecting-address-02.png` | TODO |  |  |
| ios+android | disconnecting-address | 03 | M3 | `apps/mobile/src/components/settings/DisconnectModal.tsx` | DELETE /v1/accounts/:id | `.mobbin-ref/notion-ios/disconnecting-address-03.png` | TODO |  |  |
| ios+android | disconnecting-address | 04 | M3 | `apps/mobile/src/components/settings/DisconnectModal.tsx` | DELETE /v1/accounts/:id | `.mobbin-ref/notion-ios/disconnecting-address-04.png` | TODO |  |  |
| ios+android | drafts | 01 | M2 | `apps/mobile/src/components/FolderDrawer.tsx` | GET /v1/mail/drafts | `.mobbin-ref/notion-ios/drafts-01.png` | TODO |  |  |
| ios+android | drafts | 02 | M2 | `apps/mobile/src/components/FolderDrawer.tsx` | GET /v1/mail/drafts | `.mobbin-ref/notion-ios/drafts-02.png` | TODO |  |  |
| ios+android | drafts | 03 | M2 | `apps/mobile/src/components/FolderDrawer.tsx` | GET /v1/mail/drafts | `.mobbin-ref/notion-ios/drafts-03.png` | TODO |  |  |
| ios+android | email-detail | 01 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-ios/email-detail-01.png` | TODO |  |  |
| ios+android | email-detail | 02 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-ios/email-detail-02.png` | TODO |  |  |
| ios+android | email-detail | 03 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-ios/email-detail-03.png` | TODO |  |  |
| ios+android | email-detail | 04 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | GET /v1/mail/threads/:id | `.mobbin-ref/notion-ios/email-detail-04.png` | TODO |  |  |
| ios+android | filtering | 01 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/mail/threads?unread&from&label&hasAttachment | `.mobbin-ref/notion-ios/filtering-01.png` | TODO |  |  |
| ios+android | filtering | 02 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/mail/threads?unread&from&label&hasAttachment | `.mobbin-ref/notion-ios/filtering-02.png` | TODO |  |  |
| ios+android | filtering | 03 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/mail/threads?unread&from&label&hasAttachment | `.mobbin-ref/notion-ios/filtering-03.png` | TODO |  |  |
| ios+android | giving-feedback | 01 | M3 | `apps/mobile/src/components/settings/FeedbackSheetModal.tsx` | POST /v1/feedback | `.mobbin-ref/notion-ios/giving-feedback-01.png` | TODO |  |  |
| ios+android | giving-feedback | 02 | M3 | `apps/mobile/src/components/settings/FeedbackSheetModal.tsx` | POST /v1/feedback | `.mobbin-ref/notion-ios/giving-feedback-02.png` | TODO |  |  |
| ios+android | giving-feedback | 03 | M3 | `apps/mobile/src/components/settings/FeedbackSheetModal.tsx` | POST /v1/feedback | `.mobbin-ref/notion-ios/giving-feedback-03.png` | TODO |  |  |
| ios+android | giving-feedback | 04 | M3 | `apps/mobile/src/components/settings/FeedbackSheetModal.tsx` | POST /v1/feedback | `.mobbin-ref/notion-ios/giving-feedback-04.png` | TODO |  |  |
| ios+android | mail | 01 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/mail/threads | `.mobbin-ref/notion-ios/mail-01.png` | TODO |  |  |
| ios+android | mail | 02 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/mail/threads | `.mobbin-ref/notion-ios/mail-02.png` | TODO |  |  |
| ios+android | mail | 03 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/mail/threads | `.mobbin-ref/notion-ios/mail-03.png` | TODO |  |  |
| ios+android | mail | 04 | M2 | `apps/mobile/src/screens/InboxScreen.tsx` | GET /v1/mail/threads | `.mobbin-ref/notion-ios/mail-04.png` | TODO |  |  |
| ios+android | moving-to-spam | 01 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/move {folder:SPAM} | `.mobbin-ref/notion-ios/moving-to-spam-01.png` | TODO |  |  |
| ios+android | moving-to-spam | 02 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/move {folder:SPAM} | `.mobbin-ref/notion-ios/moving-to-spam-02.png` | TODO |  |  |
| ios+android | notification-settings | 01 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs {notifications}, POST /v1/push/devices | `.mobbin-ref/notion-ios/notification-settings-01.png` | TODO |  |  |
| ios+android | notification-settings | 02 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs {notifications}, POST /v1/push/devices | `.mobbin-ref/notion-ios/notification-settings-02.png` | TODO |  |  |
| ios+android | notification-settings | 03 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs {notifications}, POST /v1/push/devices | `.mobbin-ref/notion-ios/notification-settings-03.png` | TODO |  |  |
| ios+android | onboarding | 01 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-01.png` | TODO |  |  |
| ios+android | onboarding | 02 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-02.png` | TODO |  |  |
| ios+android | onboarding | 03 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-03.png` | TODO |  |  |
| ios+android | onboarding | 04 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-04.png` | TODO |  |  |
| ios+android | onboarding | 05 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-05.png` | TODO |  |  |
| ios+android | onboarding | 06 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-06.png` | TODO |  |  |
| ios+android | onboarding | 07 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-07.png` | TODO |  |  |
| ios+android | onboarding | 08 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-08.png` | TODO |  |  |
| ios+android | onboarding | 09 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-09.png` | TODO |  |  |
| ios+android | onboarding | 10 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-10.png` | TODO |  |  |
| ios+android | onboarding | 11 | M3 | `apps/mobile/src/screens/OnboardingScreen.tsx` | /v1/auth/signup/*, POST /v1/accounts | `.mobbin-ref/notion-ios/onboarding-11.png` | TODO |  |  |
| ios+android | reordering-swipe-actions | 01 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/reordering-swipe-actions-01.png` | TODO |  |  |
| ios+android | reordering-swipe-actions | 02 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/reordering-swipe-actions-02.png` | TODO |  |  |
| ios+android | reordering-swipe-actions | 03 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/reordering-swipe-actions-03.png` | TODO |  |  |
| ios+android | replying | 01 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/send {inReplyTo} (via M1 Compose params) | `.mobbin-ref/notion-ios/replying-01.png` | TODO |  |  |
| ios+android | replying | 02 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/send {inReplyTo} (via M1 Compose params) | `.mobbin-ref/notion-ios/replying-02.png` | TODO |  |  |
| ios+android | replying | 03 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/send {inReplyTo} (via M1 Compose params) | `.mobbin-ref/notion-ios/replying-03.png` | TODO |  |  |
| ios+android | replying | 04 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/send {inReplyTo} (via M1 Compose params) | `.mobbin-ref/notion-ios/replying-04.png` | TODO |  |  |
| ios+android | replying | 05 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/send {inReplyTo} (via M1 Compose params) | `.mobbin-ref/notion-ios/replying-05.png` | TODO |  |  |
| ios+android | replying | 06 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/send {inReplyTo} (via M1 Compose params) | `.mobbin-ref/notion-ios/replying-06.png` | TODO |  |  |
| ios+android | saving-draft | 01 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST/PATCH /v1/mail/drafts, GET /v1/mail/drafts/:id | `.mobbin-ref/notion-ios/saving-draft-01.png` | TODO |  |  |
| ios+android | saving-draft | 02 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST/PATCH /v1/mail/drafts, GET /v1/mail/drafts/:id | `.mobbin-ref/notion-ios/saving-draft-02.png` | TODO |  |  |
| ios+android | saving-draft | 03 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST/PATCH /v1/mail/drafts, GET /v1/mail/drafts/:id | `.mobbin-ref/notion-ios/saving-draft-03.png` | TODO |  |  |
| ios+android | scheduling-email | 01 | M1 | `apps/mobile/src/components/compose/ScheduleSheet.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-ios/scheduling-email-01.png` | TODO |  |  |
| ios+android | scheduling-email | 02 | M1 | `apps/mobile/src/components/compose/ScheduleSheet.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-ios/scheduling-email-02.png` | TODO |  |  |
| ios+android | scheduling-email | 03 | M1 | `apps/mobile/src/components/compose/ScheduleSheet.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-ios/scheduling-email-03.png` | TODO |  |  |
| ios+android | scheduling-email | 04 | M1 | `apps/mobile/src/components/compose/ScheduleSheet.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-ios/scheduling-email-04.png` | TODO |  |  |
| ios+android | scheduling-email | 05 | M1 | `apps/mobile/src/components/compose/ScheduleSheet.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-ios/scheduling-email-05.png` | TODO |  |  |
| ios+android | scheduling-email | 06 | M1 | `apps/mobile/src/components/compose/ScheduleSheet.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-ios/scheduling-email-06.png` | TODO |  |  |
| ios+android | scheduling-email | 07 | M1 | `apps/mobile/src/components/compose/ScheduleSheet.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-ios/scheduling-email-07.png` | TODO |  |  |
| ios+android | scheduling-email | 08 | M1 | `apps/mobile/src/components/compose/ScheduleSheet.tsx` | POST /v1/mail/send {scheduledAt} | `.mobbin-ref/notion-ios/scheduling-email-08.png` | TODO |  |  |
| ios+android | scheduling-reminder | 01 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-ios/scheduling-reminder-01.png` | TODO |  |  |
| ios+android | scheduling-reminder | 02 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-ios/scheduling-reminder-02.png` | TODO |  |  |
| ios+android | scheduling-reminder | 03 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-ios/scheduling-reminder-03.png` | TODO |  |  |
| ios+android | scheduling-reminder | 04 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-ios/scheduling-reminder-04.png` | TODO |  |  |
| ios+android | scheduling-reminder | 05 | M2 | `apps/mobile/src/screens/ThreadScreen.tsx` | POST /v1/mail/threads/:id/snooze | `.mobbin-ref/notion-ios/scheduling-reminder-05.png` | TODO |  |  |
| ios+android | searching | 01 | M3 | `apps/mobile/src/screens/SearchScreen.tsx` | GET /v1/mail/threads?q=, GET /v1/contacts?q= | `.mobbin-ref/notion-ios/searching-01.png` | TODO |  |  |
| ios+android | searching | 02 | M3 | `apps/mobile/src/screens/SearchScreen.tsx` | GET /v1/mail/threads?q=, GET /v1/contacts?q= | `.mobbin-ref/notion-ios/searching-02.png` | TODO |  |  |
| ios+android | searching | 03 | M3 | `apps/mobile/src/screens/SearchScreen.tsx` | GET /v1/mail/threads?q=, GET /v1/contacts?q= | `.mobbin-ref/notion-ios/searching-03.png` | TODO |  |  |
| ios+android | sending-email | 01 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-01.png` | TODO |  |  |
| ios+android | sending-email | 02 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-02.png` | TODO |  |  |
| ios+android | sending-email | 03 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-03.png` | TODO |  |  |
| ios+android | sending-email | 04 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-04.png` | TODO |  |  |
| ios+android | sending-email | 05 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-05.png` | TODO |  |  |
| ios+android | sending-email | 06 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-06.png` | TODO |  |  |
| ios+android | sending-email | 07 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-07.png` | TODO |  |  |
| ios+android | sending-email | 08 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-08.png` | TODO |  |  |
| ios+android | sending-email | 09 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-09.png` | TODO |  |  |
| ios+android | sending-email | 10 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments, undoSendSeconds} | `.mobbin-ref/notion-ios/sending-email-10.png` | TODO |  |  |
| ios+android | sent | 01 | M2 | `apps/mobile/src/components/FolderDrawer.tsx` | GET /v1/mail/threads?folder=SENT | `.mobbin-ref/notion-ios/sent-01.png` | TODO |  |  |
| ios+android | sent | 02 | M2 | `apps/mobile/src/components/FolderDrawer.tsx` | GET /v1/mail/threads?folder=SENT | `.mobbin-ref/notion-ios/sent-02.png` | TODO |  |  |
| ios+android | settings | 01 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-ios/settings-01.png` | TODO |  |  |
| ios+android | settings | 02 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | GET/PUT /v1/prefs | `.mobbin-ref/notion-ios/settings-02.png` | TODO |  |  |
| ios+android | swipe-settings | 01 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/swipe-settings-01.png` | TODO |  |  |
| ios+android | swipe-settings | 02 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/swipe-settings-02.png` | TODO |  |  |
| ios+android | swipe-settings | 03 | M3 | `apps/mobile/src/components/settings/SwipeSettingsModal.tsx` | GET/PUT /v1/prefs {swipeActions} | `.mobbin-ref/notion-ios/swipe-settings-03.png` | TODO |  |  |
| ios+android | switching-account | 01 | M3 | `apps/mobile/src/screens/AccountScreen.tsx` | GET /v1/accounts, POST /v1/accounts/:id/resume | `.mobbin-ref/notion-ios/switching-account-01.png` | TODO |  |  |
| ios+android | switching-account | 02 | M3 | `apps/mobile/src/screens/AccountScreen.tsx` | GET /v1/accounts, POST /v1/accounts/:id/resume | `.mobbin-ref/notion-ios/switching-account-02.png` | TODO |  |  |
| ios+android | switching-account | 03 | M3 | `apps/mobile/src/screens/AccountScreen.tsx` | GET /v1/accounts, POST /v1/accounts/:id/resume | `.mobbin-ref/notion-ios/switching-account-03.png` | TODO |  |  |
| ios+android | switching-account | 04 | M3 | `apps/mobile/src/screens/AccountScreen.tsx` | GET /v1/accounts, POST /v1/accounts/:id/resume | `.mobbin-ref/notion-ios/switching-account-04.png` | TODO |  |  |
| ios+android | text-formatting | 01 | M1 | `apps/mobile/src/components/compose/FormattingToolbar.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-ios/text-formatting-01.png` | TODO |  |  |
| ios+android | text-formatting | 02 | M1 | `apps/mobile/src/components/compose/FormattingToolbar.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-ios/text-formatting-02.png` | TODO |  |  |
| ios+android | text-formatting | 03 | M1 | `apps/mobile/src/components/compose/FormattingToolbar.tsx` | POST /v1/mail/send (html body) | `.mobbin-ref/notion-ios/text-formatting-03.png` | TODO |  |  |
| ios+android | turning-on-notifications | 01 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | POST /v1/push/devices (expo-notifications) | `.mobbin-ref/notion-ios/turning-on-notifications-01.png` | TODO |  |  |
| ios+android | turning-on-notifications | 02 | M3 | `apps/mobile/src/screens/SettingsScreen.tsx` | POST /v1/push/devices (expo-notifications) | `.mobbin-ref/notion-ios/turning-on-notifications-02.png` | TODO |  |  |
| ios+android | uploading-file | 01 | M1 | `apps/mobile/src/components/compose/AttachmentChips.tsx` | POST /v1/mail/send {attachments} | `.mobbin-ref/notion-ios/uploading-file-01.png` | TODO |  |  |
| ios+android | uploading-file | 02 | M1 | `apps/mobile/src/components/compose/AttachmentChips.tsx` | POST /v1/mail/send {attachments} | `.mobbin-ref/notion-ios/uploading-file-02.png` | TODO |  |  |
| ios+android | uploading-file | 03 | M1 | `apps/mobile/src/components/compose/AttachmentChips.tsx` | POST /v1/mail/send {attachments} | `.mobbin-ref/notion-ios/uploading-file-03.png` | TODO |  |  |
| ios+android | uploading-image | 01 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments} (expo-image-picker) | `.mobbin-ref/notion-ios/uploading-image-01.png` | TODO |  |  |
| ios+android | uploading-image | 02 | M1 | `apps/mobile/src/screens/ComposeScreen.tsx` | POST /v1/mail/send {attachments} (expo-image-picker) | `.mobbin-ref/notion-ios/uploading-image-02.png` | TODO |  |  |
