# QuantMail UI spec (supersedes PARITY.md)

Source of truth for the web + mobile rebuild. Refs live next to this file (`<folder>/<slug>-NN.png`).
Ignore the bottom ~120px Mobbin banner in every ref. Brand is QuantMail only.

## 1. Principles
1. Copy the ref layout, spacing and hierarchy. Do not invent new chrome.
2. Every visible control calls a real backend route or is removed. No fake data, no "coming soon" buttons except Gmail/Outlook OAuth.
3. No session without a real `token` from `/v1/auth/signup/complete` or `/v1/auth/login`. Auth screens cannot be dismissed.
4. Theme variables only (`globals.css` on web, `ThemeProvider` on mobile). Light and dark both work.
5. One question per auth page (Outlook/Microsoft pattern).

## 2. Tokens
| Role | Web var | Mobile theme key |
|---|---|---|
| App bg | `--obsidian` | `colors.background` |
| Nav surface | `--sidebar` | `colors.surface` |
| Row hover / selected | `--card-hover` / `--accent-soft` | `colors.surfaceHover` / `colors.primarySoft` |
| Hairline | `--border` (1px) | `colors.border` (StyleSheet.hairlineWidth) |
| Text / secondary / tertiary | `--text` / `--muted` / `--dim` | `colors.text` / `textSecondary` / `textTertiary` |
| Primary | `--accent` | `colors.primary` |
| Danger | `--danger` | `colors.error` |

Type scale: H1 28/34 bold (auth), view title 17 semibold (mobile) / 15 semibold (web), row sender 15 semibold unread / regular read, subject 14, preview 14 muted, meta 12 muted.
Spacing: 16 side margin mobile, 8/12/16/24 steps. Radius: field 4 (auth), button 4 (auth) / 8 (app), card 12, chip 999.

## 3. Auth + account (AUTH / ACC)
Refs: `outlook-ios/onboarding-01..04`, `setting-up-an-account-01..06`, `logging-in-01`, `adding-another-account-01`, `accounts-01..03`, `logging-out-01..06`.

Layout (all platforms, centered column max 440px on web, full width on mobile):
- Top bar: back chevron left (hidden on first step), "?" help right, hairline below.
- QuantMail logo mark ~24px, left-aligned on web card, centered on mobile.
- Identity chip under the logo once an address is chosen: pill, 1px `--border`, 15 semibold, persists across steps.
- H1 28 bold, helper 17 `--muted`.
- Outlined field, 44px min height, floating label, focus = 2px `--accent` bottom border. Inline error text in `--danger` under the field.
- Primary: full-width `--accent` button 48px, radius 4. Secondary text link below ("Sign in instead", "Create one").
- Footer links 14 `--muted`: "Help and feedback", "Privacy and cookies".

Flows:
- `AUTH-1 Welcome`: logo, "Welcome to QuantMail", [Create account] primary, [Sign in] secondary.
- `AUTH-2 Sign in`: "Sign in" + "Email or username" field -> Next -> `AUTH-3 Enter password` (chip shows identifier) -> `POST /v1/auth/login {identifier,password}`. 401 `INVALID_CREDENTIALS` -> "Your account or password is incorrect."
- `AUTH-4 Create account`: "Create your QuantMail address", field with fixed suffix `@quantmail.in`, recovery email field ("We'll send a code here") -> `POST /v1/auth/signup/start {email: recovery}`.
- `AUTH-5 Verify`: "Enter code", helper "We sent a code to <email>", 6-digit field, "Resend code" link -> `POST /v1/auth/signup/verify` -> verificationToken.
- `AUTH-6 Name`: first/last name -> `AUTH-7 Password` (show/hide, `autocomplete=new-password`, min 8) -> `POST /v1/auth/signup/complete {verificationToken,handle,displayName,password}`.
- `AUTH-8 Done`: "You're all set", chip with new address, [Open inbox]. Only now store `{token,user}`.
- `ACC-1 Add account` (from account switcher): list "QuantMail", "Other mail (IMAP/SMTP)", "Gmail", "Outlook". Gmail/Outlook without OAuth creds open the IMAP form prefilled with host + "use an app password" helper.
- `ACC-2 Accounts` (settings): avatar, name, address per account; tap -> details with [Remove account]; [Sign out] at bottom (destructive, confirms, clears token).

## 4. Mail (MAIL)
Desktop web >=1024px (refs `notion-web/mail-01`, `message-detail-04`, `superhuman-web/inbox-01`):
- Left nav 228px `--sidebar`: account header (avatar + name + address + chevron -> switcher), compose icon top-right; Search row; "Views": Inbox (count), Saved, Categories; "Mail": All Mail, Sent, Drafts, Scheduled, Snoozed, Archive, Spam, Trash; user labels with color dot; bottom: Settings, Help.
- Main: header row (folder icon + title, refresh, filter); filter chip row (Category, Labels, Is unread, Flagged); single-line rows 38px: unread dot, sender (200px), subject bold + preview muted (flex, ellipsis), time right. Hover shows action strip right: star/flag, archive, delete, mark read, snooze. Checkbox on hover left for bulk.
- Thread opens as a centered sheet over the list (Notion style, max 860px, close/up/down at top-left, actions top-right: print, snooze, label, archive, delete, more). Subject 22 semibold, "Add label" link, message cards with sender, address, To, time, reply/forward icons.
- Pagination: infinite scroll with `limit=50&offset=` until `total`.
- Between 768-1023px: nav collapses to icons, list full width, thread sheet full height.

Mobile (native + web <768px) (refs `outlook-ios/email-01`, `email-detail-01`, `filtering-emails-flagged-01`, `pinning-an-email-01`; Android `spark-android`):
- Header: avatar (opens drawer/account switcher) left, folder title "Inbox" 17 semibold center-left, search icon right.
- Tabs/filter chips: Focused/Other style row = Primary, Social, Promotions, Updates + filter (Unread, Flagged).
- Rows: 40px avatar, sender 15 semibold if unread, time right 12, subject 14, preview 2 lines muted, flag/attachment icons. Swipe right = archive, left = delete (native); long-press = select.
- FAB compose bottom-right (Android Material FAB 56px; iOS: "New mail" pill bottom-right).
- Thread: back chevron, actions top-right (archive, delete, more). Subject 20 semibold, messages as stacked cards, bottom bar Reply / Reply all / Forward.
- Drawer: accounts at top, folders, labels, Settings.

Compose (all): To/Cc/Bcc chips with contact autocomplete (`GET /v1/contacts?q=`), Subject, body, attachments (`contentBase64`, 20 MiB cap -> show 413 message), schedule send, Send. After send with undo window show toast "Sending... Undo" (`POST /v1/mail/send/:jobId/undo`).

Thread actions -> routes: archive/move/trash/spam/read/flag/snooze via `patchThreadState`; Save = ensure label def "Saved" (`POST /v1/labels`) + `POST /v1/mail/threads/:id/labels {add:["Saved"]}`; Report -> `POST /v1/mail/threads/:id/report`.

## 5. Settings (SET)
Refs `outlook-ios/settings-01`, `display-appearance-01`, `notifications-01`, `superhuman-web/settings-01`, `notion-web/settings-01`.
Grouped list (mobile) / left-tab modal (web): Accounts, Appearance (light/dark/system, density), Notifications, Signature, Undo send seconds, Blocked senders, Labels (create/rename/delete), Export data (`GET /v1/export`), Sign out.

## 6. Platform rules
- `Platform.select({ ios, android, web })` only for: FAB vs pill, haptics, swipe actions, safe-area, font family (SF vs Roboto). Everything else shared.
- Web breakpoints: `<768` mobile layout, `768-1023` compact, `>=1024` 3-pane.

## 7. Work packages (disjoint files)
- W-AUTH: `apps/web/src/components/OnboardingModal.tsx` (rewrite as `AuthFlow`), auth gate in `MailApp.tsx`, `lib/api.ts` default owner removal.
- W-MAIL: `MailList.tsx`, `ThreadView.tsx`, `styles/mail.css`.
- W-COMPOSE: `ComposeModal.tsx`, `lib/api-compose.ts`.
- W-SET: `SettingsModal.tsx`, `styles/settings.css`.
- M-AUTH: `apps/mobile/src/screens/OnboardingScreen.tsx`, auth gate in `navigation/index.tsx`.
- M-MAIL / M-SET: mobile inbox, thread, compose, settings screens.
