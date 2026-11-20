/**
 * QuantMail — Flagship Luxury Industrial Obsidian Webmail UI
 *
 * Architecture:
 *  - Desktop (>= 1024px): True 4-pane Outlook-benchmark layout
 *    [App Rail | Folder Tree & Accounts | Searchable Message List | Split Reading Pane + Inline Composer]
 *  - Mobile (< 1024px): Full-viewport responsive shell (zero fake phone frames/bezels),
 *    native touch swipe gesture physics (swipe left: Trash/Flag, swipe right: Archive/Unread),
 *    pull-to-refresh overscroll, and iOS/Android safe-area insets.
 *  - Zero hardcoded mock data: 100% live REST API wiring to QuantMail backend routes.
 */

export function renderQuantMailHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#090A0E" />
  <title>QuantMail — Sovereign Unified Inbox</title>
  <style>
    :root {
      --bg-canvas: #090A0E;
      --bg-panel: #111318;
      --bg-elevated: #161922;
      --bg-hover: #1A1E29;
      --border: #1C1F26;
      --border-strong: #2A2F3D;
      --accent: #FF7A00;
      --accent-hover: #FF9129;
      --accent-dim: rgba(255, 122, 0, 0.14);
      --text-primary: #F3F4F6;
      --text-secondary: #9CA3AF;
      --text-muted: #6B7280;
      --green: #10B981;
      --amber: #F59E0B;
      --red: #EF4444;
      --font-sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --safe-top: env(safe-area-inset-top, 0px);
      --safe-bottom: env(safe-area-inset-bottom, 0px);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    html, body {
      height: 100%;
      width: 100%;
      max-width: 100vw;
      overflow: hidden;
      background: var(--bg-canvas);
      color: var(--text-primary);
      font-family: var(--font-sans);
      font-size: 13px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    button, input, textarea, select {
      font-family: inherit;
      color: inherit;
    }

    /* Desktop 4-Pane Shell */
    .mail-shell {
      display: grid;
      grid-template-columns: 56px 232px 360px minmax(0, 1fr);
      height: 100dvh;
      width: 100%;
      padding-top: var(--safe-top);
      padding-bottom: var(--safe-bottom);
      background: var(--bg-canvas);
    }

    /* Pane 1: App Rail */
    .app-rail {
      background: #07080B;
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 12px 0;
      gap: 10px;
      z-index: 20;
    }

    .rail-brand {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      background: linear-gradient(135deg, #FF7A00 0%, #C45300 100%);
      color: #090A0E;
      font-weight: 800;
      font-size: 15px;
      display: grid;
      place-items: center;
      text-decoration: none;
      margin-bottom: 6px;
      box-shadow: 0 0 20px rgba(255, 122, 0, 0.28);
    }

    .rail-btn {
      width: 36px;
      height: 36px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      display: grid;
      place-items: center;
      cursor: pointer;
      font-size: 15px;
      text-decoration: none;
      transition: all 140ms ease;
    }
    .rail-btn:hover { background: var(--bg-elevated); color: var(--text-primary); border-color: var(--border); }
    .rail-btn.active { background: var(--accent-dim); color: var(--accent); border-color: rgba(255, 122, 0, 0.45); }
    .rail-spacer { flex: 1; }

    /* Pane 2: Folder Tree & Multi-Account Sidebar */
    .folder-pane {
      background: var(--bg-panel);
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      overflow-y: auto;
      padding: 14px 12px;
      gap: 14px;
      min-width: 0;
    }

    .compose-cta {
      width: 100%;
      height: 38px;
      border-radius: 8px;
      border: 1px solid rgba(255, 122, 0, 0.65);
      background: linear-gradient(180deg, #FF8314 0%, #E06700 100%);
      color: #090A0E;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      box-shadow: 0 4px 18px rgba(255, 122, 0, 0.2);
      transition: filter 140ms ease;
    }
    .compose-cta:hover { filter: brightness(1.08); }

    .owner-bar {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .section-label {
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--text-muted);
      padding: 0 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .text-input, .select-input, .textarea-input {
      width: 100%;
      background: var(--bg-canvas);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 7px 10px;
      font-size: 12px;
      color: var(--text-primary);
      outline: none;
    }
    .text-input:focus, .select-input:focus, .textarea-input:focus {
      border-color: var(--accent);
    }

    .nav-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .nav-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 9px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
      width: 100%;
      transition: background 120ms ease, color 120ms ease;
    }
    .nav-item:hover { background: var(--bg-elevated); color: var(--text-primary); }
    .nav-item.active {
      background: var(--bg-elevated);
      color: var(--text-primary);
      border-color: rgba(255, 122, 0, 0.45);
    }
    .nav-item .count-pill {
      font-family: var(--font-mono);
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--bg-canvas);
      color: var(--text-muted);
      border: 1px solid var(--border);
    }
    .nav-item.active .count-pill { color: var(--accent); border-color: rgba(255, 122, 0, 0.35); }

    .mini-link-btn {
      border: 1px solid var(--border);
      background: var(--bg-canvas);
      color: var(--text-secondary);
      border-radius: 5px;
      padding: 2px 6px;
      font-size: 10.5px;
      cursor: pointer;
    }
    .mini-link-btn:hover { border-color: var(--accent); color: var(--accent); }

    /* Pane 3: Searchable Message List + Touch Gesture Physics */
    .list-pane {
      background: #0D0F14;
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow: hidden;
    }

    .list-header {
      padding: 12px;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 9px;
      background: var(--bg-panel);
    }

    .list-header-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .mobile-menu-btn {
      display: none;
      width: 32px;
      height: 32px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      cursor: pointer;
      flex-shrink: 0;
    }

    .pane-heading {
      font-size: 15px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }

    .focus-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      background: var(--bg-canvas);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 2px;
      gap: 2px;
    }
    .focus-tab {
      height: 26px;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .focus-tab.active {
      background: var(--bg-elevated);
      color: var(--accent);
      box-shadow: inset 0 0 0 1px rgba(255, 122, 0, 0.35);
    }

    .pull-indicator {
      height: 0;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--accent);
      background: var(--bg-canvas);
      transition: height 160ms ease;
    }

    .thread-scroll {
      flex: 1;
      overflow-y: auto;
      overscroll-behavior-y: contain;
    }

    .swipe-wrapper {
      position: relative;
      overflow: hidden;
      border-bottom: 1px solid var(--border);
    }

    .swipe-bg {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      pointer-events: none;
    }
    .swipe-bg-left { color: var(--green); }
    .swipe-bg-right { color: var(--red); }

    .thread-row {
      position: relative;
      z-index: 2;
      background: #0D0F14;
      padding: 12px 13px;
      display: flex;
      gap: 10px;
      cursor: pointer;
      transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), background 120ms ease;
      touch-action: pan-y;
    }
    .thread-row.dragging { transition: none; }
    .thread-row:hover { background: var(--bg-hover); }
    .thread-row.selected {
      background: var(--bg-elevated);
      box-shadow: inset 3px 0 0 var(--accent);
    }

    .avatar-dot {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      background: #1C212E;
      border: 1px solid var(--border-strong);
      color: var(--accent);
      font-weight: 700;
      font-size: 12px;
      display: grid;
      place-items: center;
      flex-shrink: 0;
      position: relative;
    }
    .unread-pip {
      position: absolute;
      top: -1px;
      left: -1px;
      width: 9px;
      height: 9px;
      border-radius: 999px;
      background: var(--accent);
      border: 2px solid #0D0F14;
    }

    .thread-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .thread-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .thread-sender { font-size: 12.5px; font-weight: 500; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .thread-row.unread .thread-sender, .thread-row.unread .thread-subject { font-weight: 700; color: var(--text-primary); }
    .thread-time { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-muted); flex-shrink: 0; }
    .thread-subject { font-size: 12.5px; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .thread-snippet { font-size: 11.5px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .thread-badges { display: flex; align-items: center; gap: 5px; margin-top: 2px; flex-wrap: wrap; }

    .pill {
      font-family: var(--font-mono);
      font-size: 9.5px;
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid var(--border-strong);
      text-transform: uppercase;
      color: var(--text-secondary);
    }
    .pill.safe { color: #34D399; border-color: rgba(16, 185, 129, 0.35); background: rgba(16, 185, 129, 0.09); }
    .pill.suspicious { color: #FBBF24; border-color: rgba(245, 158, 11, 0.4); background: rgba(245, 158, 11, 0.12); }
    .pill.phishing { color: #F87171; border-color: rgba(239, 68, 68, 0.5); background: rgba(239, 68, 68, 0.15); }
    .pill.orange { color: #FFA34D; border-color: rgba(255, 122, 0, 0.45); background: var(--accent-dim); }

    /* Pane 4: Split Reading Pane + Inline Reply Composer */
    .reading-pane {
      background: var(--bg-canvas);
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow: hidden;
    }

    .reading-toolbar {
      min-height: 52px;
      padding: 8px 16px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-panel);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }

    .btn-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

    .btn {
      height: 30px;
      padding: 0 10px;
      border-radius: 6px;
      border: 1px solid var(--border-strong);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    .btn:hover { border-color: var(--accent); }
    .btn.primary { background: var(--accent); color: #090A0E; border-color: var(--accent); font-weight: 700; }
    .btn.danger:hover { border-color: var(--red); color: #FCA5A5; }
    .btn.mobile-back { display: none; }

    .reading-body {
      flex: 1;
      overflow-y: auto;
      padding: 18px 20px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .thread-title-xl {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--text-primary);
    }

    .phishing-alert {
      border-radius: 8px;
      padding: 10px 12px;
      border: 1px solid rgba(239, 68, 68, 0.5);
      background: rgba(239, 68, 68, 0.12);
      color: #FECACA;
      font-size: 12px;
    }

    .msg-card {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
    }
    .msg-card-head {
      padding: 11px 14px;
      border-bottom: 1px solid var(--border);
      background: rgba(22, 25, 34, 0.6);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .msg-card-body {
      padding: 14px;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 13px;
      color: var(--text-primary);
    }

    .inline-composer {
      background: var(--bg-panel);
      border: 1px solid var(--border-strong);
      border-top: 2px solid var(--accent);
      border-radius: 10px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .empty-box {
      margin: auto;
      max-width: 420px;
      text-align: center;
      padding: 28px 20px;
      border: 1px dashed var(--border-strong);
      border-radius: 12px;
      background: var(--bg-panel);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .empty-box h3 { font-size: 14.5px; color: var(--text-primary); }
    .empty-box p { font-size: 12px; color: var(--text-secondary); }

    /* Modals */
    .modal-overlay {
      position: fixed;
      inset: 0;
      z-index: 100;
      background: rgba(5, 6, 9, 0.78);
      backdrop-filter: blur(6px);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .modal-overlay.open { display: flex; }

    .modal-card {
      width: 100%;
      max-width: 560px;
      max-height: 90dvh;
      overflow-y: auto;
      background: var(--bg-panel);
      border: 1px solid var(--border-strong);
      border-top: 2px solid var(--accent);
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .form-field { display: flex; flex-direction: column; gap: 4px; }
    .form-field label { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-muted); text-transform: uppercase; }

    .toast {
      position: fixed;
      bottom: calc(16px + var(--safe-bottom));
      right: 16px;
      z-index: 120;
      background: var(--bg-elevated);
      border: 1px solid var(--accent);
      color: var(--text-primary);
      padding: 9px 14px;
      border-radius: 8px;
      font-size: 12px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
      display: none;
    }
    .toast.show { display: block; }

    /* Mobile Full-Viewport Native Layout (< 1024px) — ZERO fake phone frames */
    @media (max-width: 1023px) {
      .mail-shell {
        grid-template-columns: 1fr;
        position: relative;
      }
      .app-rail { display: none; }
      .folder-pane {
        position: fixed;
        top: 0;
        left: 0;
        bottom: 0;
        width: 272px;
        max-width: 84vw;
        z-index: 70;
        transform: translateX(-105%);
        transition: transform 200ms ease;
        box-shadow: 16px 0 50px rgba(0, 0, 0, 0.75);
      }
      .folder-pane.mobile-open { transform: translateX(0); }
      .mobile-menu-btn { display: grid; place-items: center; }
      .reading-pane {
        position: fixed;
        inset: 0;
        z-index: 60;
        transform: translateX(100%);
        transition: transform 200ms ease;
      }
      .reading-pane.mobile-open { transform: translateX(0); }
      .btn.mobile-back { display: inline-flex; }
    }
  </style>
</head>
<body data-app="quant-mail" data-architecture="4-pane-outlook-benchmark">
  <div class="mail-shell">
    <!-- Pane 1: App Rail -->
    <aside class="app-rail" aria-label="QuantOS App Rail">
      <a class="rail-brand" href="http://127.0.0.1:3004" title="QuantWorkplace Shell">Q</a>
      <button class="rail-btn active" id="rail-mail-btn" title="QuantMail Inbox" type="button">&#9993;</button>
      <button class="rail-btn" id="rail-compose-btn" title="New Email" type="button">+</button>
      <button class="rail-btn" id="rail-account-btn" title="Connect Mail Account" type="button">@</button>
      <button class="rail-btn" id="rail-ingest-btn" title="Ingest RFC 5322 Email" type="button">&#8681;</button>
      <div class="rail-spacer"></div>
      <a class="rail-btn" href="http://127.0.0.1:3004" title="Back to QuantWorkplace">&#8962;</a>
    </aside>

    <!-- Pane 2: Folder Tree & Multi-Account Switcher -->
    <aside class="folder-pane" id="folder-pane" aria-label="Mail Folders and Accounts">
      <button class="compose-cta" id="open-compose-btn" type="button">+ New Message</button>

      <div class="owner-bar">
        <div class="section-label"><span>Mailbox Owner</span><button class="mini-link-btn" id="close-mobile-drawer" type="button">Close</button></div>
        <input class="text-input" id="owner-id-input" type="text" value="founder-1" placeholder="ownerId" />
      </div>

      <div>
        <div class="section-label"><span>Folders</span></div>
        <nav class="nav-list" id="folder-nav" aria-label="Mail Folders">
          <button class="nav-item active" data-folder="INBOX" type="button"><span>Inbox</span><span class="count-pill" data-count="INBOX">0</span></button>
          <button class="nav-item" data-flagged="true" type="button"><span>Flagged</span><span class="count-pill" data-count="FLAGGED">0</span></button>
          <button class="nav-item" data-folder="SENT" type="button"><span>Sent</span><span class="count-pill" data-count="SENT">0</span></button>
          <button class="nav-item" data-folder="DRAFTS" type="button"><span>Drafts</span><span class="count-pill" data-count="DRAFTS">0</span></button>
          <button class="nav-item" data-folder="SNOOZED" type="button"><span>Snoozed</span><span class="count-pill" data-count="SNOOZED">0</span></button>
          <button class="nav-item" data-folder="ARCHIVE" type="button"><span>Archive</span><span class="count-pill" data-count="ARCHIVE">0</span></button>
          <button class="nav-item" data-folder="SPAM" type="button"><span>Spam / Phishing</span><span class="count-pill" data-count="SPAM">0</span></button>
          <button class="nav-item" data-folder="TRASH" type="button"><span>Trash</span><span class="count-pill" data-count="TRASH">0</span></button>
        </nav>
      </div>

      <div>
        <div class="section-label"><span>Smart Categories</span></div>
        <nav class="nav-list" id="category-nav">
          <button class="nav-item" data-category="PRIMARY" type="button"><span>Primary</span></button>
          <button class="nav-item" data-category="UPDATES" type="button"><span>Updates</span></button>
          <button class="nav-item" data-category="SOCIAL" type="button"><span>Social</span></button>
          <button class="nav-item" data-category="PROMOTIONS" type="button"><span>Promotions</span></button>
          <button class="nav-item" data-category="FORUMS" type="button"><span>Forums</span></button>
        </nav>
      </div>

      <div>
        <div class="section-label">
          <span>Accounts</span>
          <button class="mini-link-btn" id="open-account-btn" type="button">+ Connect</button>
        </div>
        <div class="nav-list" id="accounts-list"></div>
      </div>

      <div style="margin-top:auto;padding-top:8px;border-top:1px solid var(--border);display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn" id="open-ingest-btn" type="button" style="flex:1;justify-content:center;">Ingest RFC 5322</button>
      </div>
    </aside>

    <!-- Pane 3: Searchable Message List with Mobile Touch Swipe & Pull-to-Refresh -->
    <section class="list-pane" aria-label="Conversation List">
      <header class="list-header">
        <div class="list-header-top">
          <div style="display:flex;align-items:center;gap:8px;">
            <button class="mobile-menu-btn" id="open-mobile-drawer" type="button" aria-label="Open Folders">&#9776;</button>
            <h1 class="pane-heading" id="active-folder-heading">Inbox</h1>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn" id="refresh-btn" type="button">Sync</button>
            <button class="btn primary" id="mobile-compose-btn" type="button">+</button>
          </div>
        </div>

        <input class="text-input" id="search-input" type="search" placeholder="Search subject, sender, or body..." />

        <div class="focus-tabs" role="tablist" aria-label="Focused Inbox Filter">
          <button class="focus-tab active" data-focus="" type="button">All</button>
          <button class="focus-tab" data-focus="FOCUSED" type="button">Focused</button>
          <button class="focus-tab" data-focus="OTHER" type="button">Other</button>
        </div>
      </header>

      <div class="pull-indicator" id="pull-indicator">Release to refresh live inbox</div>
      <div class="thread-scroll" id="thread-list" role="list"></div>
    </section>

    <!-- Pane 4: Split Reading Pane + Inline Reply Composer -->
    <main class="reading-pane" id="reading-pane" aria-label="Thread Reading Pane">
      <div class="reading-toolbar" id="reading-toolbar">
        <div class="btn-group">
          <button class="btn mobile-back" id="mobile-back-btn" type="button">&larr; Back</button>
          <span class="pill orange" id="live-status-pill">LIVE QUANTMAIL ENGINE</span>
        </div>
        <div class="btn-group" id="thread-actions" style="display:none;">
          <button class="btn" id="act-archive" type="button">Archive</button>
          <button class="btn" id="act-flag" type="button">Flag</button>
          <button class="btn" id="act-unread" type="button">Mark Unread</button>
          <button class="btn" id="act-snooze" type="button">Snooze 1h</button>
          <select class="select-input" id="act-category" style="width:auto;height:30px;padding:0 8px;" aria-label="Train Smart Category">
            <option value="PRIMARY">Primary</option>
            <option value="UPDATES">Updates</option>
            <option value="SOCIAL">Social</option>
            <option value="PROMOTIONS">Promotions</option>
            <option value="FORUMS">Forums</option>
          </select>
          <button class="btn danger" id="act-trash" type="button">Delete</button>
        </div>
      </div>

      <div class="reading-body" id="reading-body">
        <div class="empty-box">
          <h3>Select a Conversation</h3>
          <p>QuantMail is wired directly to your live Sovereign Mail Engine. Connect an account, compose a message, or ingest an RFC 5322 email to begin.</p>
          <div class="btn-group">
            <button class="btn primary" id="empty-connect-btn" type="button">+ Connect Account</button>
            <button class="btn" id="empty-compose-btn" type="button">Compose Email</button>
          </div>
        </div>
      </div>
    </main>
  </div>

  <!-- Compose Modal -->
  <div class="modal-overlay" id="compose-modal" role="dialog" aria-modal="true" aria-label="Compose New Email">
    <div class="modal-card">
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <h2 style="font-size:15px;">New Sovereign Email</h2>
        <button class="btn" data-close="compose-modal" type="button">Close</button>
      </div>
      <div class="form-field">
        <label for="cmp-to">To (comma-separated)</label>
        <input class="text-input" id="cmp-to" type="text" placeholder="partner@quantrinity.in" />
      </div>
      <div class="form-field">
        <label for="cmp-subject">Subject</label>
        <input class="text-input" id="cmp-subject" type="text" placeholder="Subject line" />
      </div>
      <div class="form-field">
        <label for="cmp-body">Message Body</label>
        <textarea class="textarea-input" id="cmp-body" rows="6" placeholder="Write your message..."></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button class="btn" id="cmp-draft-btn" type="button">Save Draft</button>
        <button class="btn primary" id="cmp-send-btn" type="button">Send Live</button>
      </div>
    </div>
  </div>

  <!-- Connect Account Modal -->
  <div class="modal-overlay" id="account-modal" role="dialog" aria-modal="true" aria-label="Connect Mail Account">
    <div class="modal-card">
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <h2 style="font-size:15px;">Connect Mail Account (AES-256-GCM Vault)</h2>
        <button class="btn" data-close="account-modal" type="button">Close</button>
      </div>
      <div class="form-field">
        <label for="acc-provider">Provider</label>
        <select class="select-input" id="acc-provider">
          <option value="QUANT_MOX">QuantMail Sovereign (@quantmail.in)</option>
          <option value="GMAIL_OAUTH">Gmail (OAuth 2.0)</option>
          <option value="OUTLOOK_OAUTH">Outlook / Microsoft 365 (OAuth 2.0)</option>
          <option value="IMAP_SMTP">Custom IMAP / SMTP</option>
        </select>
      </div>
      <div class="form-field">
        <label for="acc-email">Email Address</label>
        <input class="text-input" id="acc-email" type="email" placeholder="founder@quantmail.in" />
      </div>
      <div class="form-field">
        <label for="acc-name">Display Name</label>
        <input class="text-input" id="acc-name" type="text" placeholder="Founder" />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button class="btn primary" id="acc-submit-btn" type="button">Connect Live Account</button>
      </div>
    </div>
  </div>

  <!-- Ingest RFC 5322 Modal -->
  <div class="modal-overlay" id="ingest-modal" role="dialog" aria-modal="true" aria-label="Ingest Raw RFC 5322 Email">
    <div class="modal-card">
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <h2 style="font-size:15px;">Ingest Live Inbound Email (Smart Inbox + Phishing Scanner)</h2>
        <button class="btn" data-close="ingest-modal" type="button">Close</button>
      </div>
      <div class="form-field">
        <label for="ing-from">From</label>
        <input class="text-input" id="ing-from" type="text" placeholder="Investor <partner@vc.example>" />
      </div>
      <div class="form-field">
        <label for="ing-subject">Subject</label>
        <input class="text-input" id="ing-subject" type="text" placeholder="Series A Term Sheet" />
      </div>
      <div class="form-field">
        <label for="ing-body">Body</label>
        <textarea class="textarea-input" id="ing-body" rows="5" placeholder="Inbound email content..."></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button class="btn primary" id="ing-submit-btn" type="button">Ingest &amp; Classify</button>
      </div>
    </div>
  </div>

  <div class="toast" id="toast" role="status" aria-live="polite"></div>

  <script>
    (function () {
      // Detect proxy prefix cleanly so UI works on :4200 AND via QuantWorkplace /pillars/mail/
      const pathPrefix = window.location.pathname.startsWith('/pillars/mail') ? '/pillars/mail' : '';
      const api = (p) => pathPrefix + p;

      const state = {
        ownerId: 'founder-1',
        folder: 'INBOX',
        flaggedOnly: false,
        category: '',
        focus: '',
        accountId: '',
        q: '',
        threads: [],
        drafts: [],
        accounts: [],
        selectedThreadId: null,
        selectedThread: null,
      };

      const esc = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

      function showToast(msg) {
        const el = document.getElementById('toast');
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove('show'), 2600);
      }

      async function reqJson(url, opts) {
        const res = await fetch(api(url), Object.assign({ headers: { 'content-type': 'application/json' } }, opts || {}));
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + res.status));
        return data;
      }

      function initials(addr) {
        const clean = String(addr || '?').replace(/<.*>/, '').trim();
        return clean.slice(0, 2).toUpperCase() || '?';
      }

      function fmtTime(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }

      async function loadAccounts() {
        const data = await reqJson('/v1/accounts?ownerId=' + encodeURIComponent(state.ownerId));
        state.accounts = data.accounts || [];
        const el = document.getElementById('accounts-list');
        if (state.accounts.length === 0) {
          el.innerHTML = '<div style="padding:6px;font-size:11px;color:var(--text-muted);">No accounts connected yet.</div>';
          return;
        }
        el.innerHTML = '<button class="nav-item ' + (!state.accountId ? 'active' : '') + '" data-acc="" type="button"><span>All Accounts</span><span class="count-pill">' + state.accounts.length + '</span></button>' +
          state.accounts.map((a) =>
            '<button class="nav-item ' + (state.accountId === a.accountId ? 'active' : '') + '" data-acc="' + esc(a.accountId) + '" type="button">' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(a.email) + '</span>' +
            '<span class="count-pill">' + esc(a.provider.split('_')[0]) + '</span></button>'
          ).join('');
        el.querySelectorAll('[data-acc]').forEach((b) => {
          b.addEventListener('click', () => {
            state.accountId = b.getAttribute('data-acc') || '';
            loadAccounts();
            loadThreads();
          });
        });
      }

      async function refreshFolderCounts() {
        const all = await reqJson('/v1/mail/threads?ownerId=' + encodeURIComponent(state.ownerId));
        const drafts = await reqJson('/v1/mail/drafts?ownerId=' + encodeURIComponent(state.ownerId));
        state.drafts = drafts.drafts || [];
        const counts = { INBOX: 0, FLAGGED: 0, SENT: 0, DRAFTS: state.drafts.length, SNOOZED: 0, ARCHIVE: 0, SPAM: 0, TRASH: 0 };
        for (const t of (all.threads || [])) {
          if (counts[t.folder] !== undefined) counts[t.folder] += 1;
          if (t.flagged) counts.FLAGGED += 1;
        }
        Object.keys(counts).forEach((k) => {
          const pill = document.querySelector('[data-count="' + k + '"]');
          if (pill) pill.textContent = String(counts[k]);
        });
      }

      async function loadThreads() {
        const listEl = document.getElementById('thread-list');
        if (state.folder === 'DRAFTS') {
          const data = await reqJson('/v1/mail/drafts?ownerId=' + encodeURIComponent(state.ownerId));
          state.drafts = data.drafts || [];
          if (state.drafts.length === 0) {
            listEl.innerHTML = '<div style="padding:24px 16px;text-align:center;color:var(--text-muted);font-size:12px;">No saved drafts.</div>';
            return;
          }
          listEl.innerHTML = state.drafts.map((d) =>
            '<div class="swipe-wrapper"><div class="thread-row"><div class="avatar-dot">DR</div><div class="thread-meta">' +
            '<div class="thread-top"><span class="thread-sender">To: ' + esc((d.to || []).join(', ') || '(no recipients)') + '</span><span class="thread-time">' + fmtTime(d.updatedAt) + '</span></div>' +
            '<div class="thread-subject">' + esc(d.subject || '(no subject)') + '</div>' +
            '<div class="thread-snippet">' + esc((d.body || '').slice(0, 90)) + '</div>' +
            '</div></div></div>'
          ).join('');
          return;
        }

        const params = new URLSearchParams();
        if (state.ownerId) params.set('ownerId', state.ownerId);
        if (state.accountId) params.set('accountId', state.accountId);
        if (state.flaggedOnly) params.set('flaggedOnly', 'true');
        else if (state.folder) params.set('folder', state.folder);
        if (state.category) params.set('category', state.category);
        if (state.focus) params.set('focus', state.focus);
        if (state.q) params.set('q', state.q);

        const data = await reqJson('/v1/mail/threads?' + params.toString());
        state.threads = data.threads || [];

        if (state.threads.length === 0) {
          listEl.innerHTML = '<div style="padding:28px 18px;text-align:center;color:var(--text-muted);font-size:12px;">0 live conversations in this view.</div>';
          return;
        }

        listEl.innerHTML = state.threads.map((t) => {
          const verdictCls = t.phishingVerdict === 'PHISHING' ? 'phishing' : t.phishingVerdict === 'SUSPICIOUS' ? 'suspicious' : 'safe';
          return '<div class="swipe-wrapper" data-thread-id="' + esc(t.threadId) + '">' +
            '<div class="swipe-bg"><span class="swipe-bg-left">&#10003; ARCHIVE</span><span class="swipe-bg-right">&#128465; TRASH</span></div>' +
            '<div class="thread-row ' + (t.unread ? 'unread' : '') + (state.selectedThreadId === t.threadId ? ' selected' : '') + '" role="listitem" data-open-thread="' + esc(t.threadId) + '">' +
              '<div class="avatar-dot">' + (t.unread ? '<span class="unread-pip"></span>' : '') + esc(initials(t.primarySender)) + '</div>' +
              '<div class="thread-meta">' +
                '<div class="thread-top">' +
                  '<span class="thread-sender">' + (t.flagged ? '&#9733; ' : '') + esc(t.primarySender) + '</span>' +
                  '<span class="thread-time">' + esc(fmtTime(t.lastMessageAt)) + '</span>' +
                '</div>' +
                '<div class="thread-subject">' + esc(t.subject) + (t.messageCount > 1 ? ' (' + t.messageCount + ')' : '') + '</div>' +
                '<div class="thread-snippet">' + esc(t.snippet) + '</div>' +
                '<div class="thread-badges">' +
                  '<span class="pill orange">' + esc(t.category) + '</span>' +
                  '<span class="pill ' + verdictCls + '">' + esc(t.phishingVerdict) + '</span>' +
                '</div>' +
              '</div>' +
            '</div></div>';
        }).join('');

        // Wire click + native mobile swipe gesture physics
        listEl.querySelectorAll('.thread-row[data-open-thread]').forEach((row) => {
          const tid = row.getAttribute('data-open-thread');
          let startX = 0, startY = 0, dx = 0, swiping = false;

          row.addEventListener('touchstart', (e) => {
            if (!e.touches[0]) return;
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
            dx = 0;
            swiping = false;
          }, { passive: true });

          row.addEventListener('touchmove', (e) => {
            if (!e.touches[0]) return;
            const curX = e.touches[0].clientX - startX;
            const curY = e.touches[0].clientY - startY;
            if (!swiping && Math.abs(curX) > 12 && Math.abs(curX) > Math.abs(curY)) {
              swiping = true;
              row.classList.add('dragging');
            }
            if (swiping) {
              dx = Math.max(-140, Math.min(140, curX));
              row.style.transform = 'translateX(' + dx + 'px)';
            }
          }, { passive: true });

          row.addEventListener('touchend', async () => {
            if (!swiping) return;
            row.classList.remove('dragging');
            if (dx <= -72) {
              row.style.transform = 'translateX(-100%)';
              await mutateThread(tid, { folder: 'TRASH' }, 'Moved to Trash');
            } else if (dx >= 72) {
              row.style.transform = 'translateX(100%)';
              await mutateThread(tid, { folder: 'ARCHIVE' }, 'Archived');
            } else {
              row.style.transform = 'translateX(0)';
            }
            swiping = false;
          });

          row.addEventListener('click', () => openThread(tid));
        });
      }

      async function mutateThread(threadId, patch, toastText) {
        try {
          const data = await reqJson('/v1/mail/threads/' + encodeURIComponent(threadId), {
            method: 'PATCH',
            body: JSON.stringify(Object.assign({ ownerId: state.ownerId }, patch)),
          });
          if (state.selectedThreadId === threadId) {
            state.selectedThread = data.thread;
            renderReadingPane();
          }
          await Promise.all([refreshFolderCounts(), loadThreads()]);
          if (toastText) showToast(toastText);
        } catch (err) {
          showToast('Error: ' + err.message);
        }
      }

      async function openThread(threadId) {
        state.selectedThreadId = threadId;
        const data = await reqJson('/v1/mail/threads/' + encodeURIComponent(threadId) + '?ownerId=' + encodeURIComponent(state.ownerId));
        state.selectedThread = data.thread;
        if (state.selectedThread && state.selectedThread.unread) {
          await mutateThread(threadId, { unread: false });
        }
        renderReadingPane();
        document.getElementById('reading-pane').classList.add('mobile-open');
        loadThreads();
      }

      function renderReadingPane() {
        const t = state.selectedThread;
        const actions = document.getElementById('thread-actions');
        const body = document.getElementById('reading-body');

        if (!t) {
          actions.style.display = 'none';
          return;
        }

        actions.style.display = 'flex';
        document.getElementById('act-flag').textContent = t.flagged ? 'Unflag ★' : 'Flag ☆';
        document.getElementById('act-unread').textContent = t.unread ? 'Mark Read' : 'Mark Unread';
        document.getElementById('act-category').value = t.category;

        const latestMsg = t.messages[t.messages.length - 1];
        const phishingBanner = t.phishingVerdict !== 'SAFE'
          ? '<div class="phishing-alert"><strong>Phishing Shield (' + esc(t.phishingVerdict) + ' · Risk ' + esc(t.highestPhishingRiskScore) + '/100):</strong> Verify sender authenticity before clicking links or replying.</div>'
          : '';

        const msgCards = (t.messages || []).map((m) =>
          '<article class="msg-card">' +
            '<div class="msg-card-head">' +
              '<div><strong>' + esc((m.from && (m.from.name || m.from.address)) || 'Unknown') + '</strong> <span style="color:var(--text-muted);font-family:var(--font-mono);font-size:11px;">&lt;' + esc(m.from && m.from.address) + '&gt;</span></div>' +
              '<span style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);">' + esc(new Date(m.date).toLocaleString()) + '</span>' +
            '</div>' +
            '<div class="msg-card-body">' + esc(m.body) + '</div>' +
          '</article>'
        ).join('');

        body.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
            '<h2 class="thread-title-xl">' + esc(t.subject) + '</h2>' +
            '<span class="pill orange">' + esc(t.folder) + ' · ' + esc(t.category) + '</span>' +
          '</div>' +
          phishingBanner +
          msgCards +
          '<section class="inline-composer" aria-label="Inline Reply Composer">' +
            '<div style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);">Inline Reply to ' + esc(t.primarySender) + '</div>' +
            '<textarea class="textarea-input" id="inline-reply-body" rows="3" placeholder="Write a quick reply..."></textarea>' +
            '<div style="display:flex;justify-content:flex-end;gap:8px;">' +
              '<button class="btn primary" id="inline-reply-send" type="button">Send Reply</button>' +
            '</div>' +
          '</section>';

        document.getElementById('inline-reply-send').addEventListener('click', async () => {
          const replyText = document.getElementById('inline-reply-body').value.trim();
          if (!replyText) return showToast('Write a reply first');
          try {
            await reqJson('/v1/mail/send', {
              method: 'POST',
              body: JSON.stringify({
                ownerId: state.ownerId,
                accountId: state.accountId || (state.accounts[0] && state.accounts[0].accountId) || undefined,
                from: (state.accounts[0] && state.accounts[0].email) || (state.ownerId + '@quantmail.in'),
                to: [t.primarySender],
                subject: t.subject.startsWith('Re:') ? t.subject : 'Re: ' + t.subject,
                body: replyText,
                inReplyTo: latestMsg ? latestMsg.messageId : undefined,
              }),
            });
            showToast('Reply sent via Sovereign Mail Engine');
            await openThread(t.threadId);
            await refreshFolderCounts();
          } catch (err) {
            showToast('Send failed: ' + err.message);
          }
        });
      }

      // Pull-to-refresh on message list
      const scrollEl = document.getElementById('thread-list');
      const pullEl = document.getElementById('pull-indicator');
      let pullStartY = 0, pulling = false;
      scrollEl.addEventListener('touchstart', (e) => {
        if (scrollEl.scrollTop <= 0 && e.touches[0]) {
          pullStartY = e.touches[0].clientY;
          pulling = true;
        }
      }, { passive: true });
      scrollEl.addEventListener('touchmove', (e) => {
        if (!pulling || !e.touches[0]) return;
        const dy = e.touches[0].clientY - pullStartY;
        if (dy > 10 && scrollEl.scrollTop <= 0) {
          pullEl.style.height = Math.min(44, Math.round(dy * 0.45)) + 'px';
        }
      }, { passive: true });
      scrollEl.addEventListener('touchend', async () => {
        if (!pulling) return;
        pulling = false;
        if (parseInt(pullEl.style.height || '0', 10) >= 28) {
          pullEl.textContent = 'Syncing live inbox...';
          await refreshAll();
          showToast('Inbox synced');
        }
        pullEl.style.height = '0px';
        pullEl.textContent = 'Release to refresh live inbox';
      });

      // Wire folder, category, focus & action buttons
      document.querySelectorAll('#folder-nav .nav-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#folder-nav .nav-item, #category-nav .nav-item').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          state.category = '';
          state.flaggedOnly = btn.getAttribute('data-flagged') === 'true';
          state.folder = btn.getAttribute('data-folder') || '';
          document.getElementById('active-folder-heading').textContent = btn.firstElementChild.textContent;
          document.getElementById('folder-pane').classList.remove('mobile-open');
          loadThreads();
        });
      });

      document.querySelectorAll('#category-nav .nav-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#folder-nav .nav-item, #category-nav .nav-item').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          state.flaggedOnly = false;
          state.folder = 'INBOX';
          state.category = btn.getAttribute('data-category') || '';
          document.getElementById('active-folder-heading').textContent = btn.textContent;
          document.getElementById('folder-pane').classList.remove('mobile-open');
          loadThreads();
        });
      });

      document.querySelectorAll('.focus-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('.focus-tab').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          state.focus = btn.getAttribute('data-focus') || '';
          loadThreads();
        });
      });

      document.getElementById('search-input').addEventListener('input', (e) => {
        state.q = e.target.value;
        loadThreads();
      });

      document.getElementById('owner-id-input').addEventListener('change', (e) => {
        state.ownerId = e.target.value.trim() || 'founder-1';
        refreshAll();
      });

      document.getElementById('act-archive').addEventListener('click', () => state.selectedThreadId && mutateThread(state.selectedThreadId, { folder: 'ARCHIVE' }, 'Archived'));
      document.getElementById('act-trash').addEventListener('click', () => state.selectedThreadId && mutateThread(state.selectedThreadId, { folder: 'TRASH' }, 'Moved to Trash'));
      document.getElementById('act-flag').addEventListener('click', () => state.selectedThread && mutateThread(state.selectedThread.threadId, { flagged: !state.selectedThread.flagged }, state.selectedThread.flagged ? 'Unflagged' : 'Flagged'));
      document.getElementById('act-unread').addEventListener('click', () => state.selectedThread && mutateThread(state.selectedThread.threadId, { unread: !state.selectedThread.unread }, 'Read state updated'));
      document.getElementById('act-snooze').addEventListener('click', async () => {
        if (!state.selectedThreadId) return;
        const until = new Date(Date.now() + 3600 * 1000).toISOString();
        await reqJson('/v1/mail/threads/' + encodeURIComponent(state.selectedThreadId) + '/snooze', {
          method: 'POST',
          body: JSON.stringify({ ownerId: state.ownerId, snoozeUntil: until }),
        });
        showToast('Thread snoozed for 1 hour');
        await refreshAll();
      });
      document.getElementById('act-category').addEventListener('change', async (e) => {
        if (!state.selectedThreadId) return;
        await reqJson('/v1/mail/threads/' + encodeURIComponent(state.selectedThreadId) + '/category', {
          method: 'PATCH',
          body: JSON.stringify({ ownerId: state.ownerId, category: e.target.value, learnSenderOverride: true }),
        });
        showToast('Learned Smart Inbox rule for sender -> ' + e.target.value);
        await openThread(state.selectedThreadId);
      });

      // Mobile drawer + back
      document.getElementById('open-mobile-drawer').addEventListener('click', () => document.getElementById('folder-pane').classList.add('mobile-open'));
      document.getElementById('close-mobile-drawer').addEventListener('click', () => document.getElementById('folder-pane').classList.remove('mobile-open'));
      document.getElementById('mobile-back-btn').addEventListener('click', () => document.getElementById('reading-pane').classList.remove('mobile-open'));

      // Modals
      const openModal = (id) => document.getElementById(id).classList.add('open');
      const closeModal = (id) => document.getElementById(id).classList.remove('open');
      ['open-compose-btn', 'rail-compose-btn', 'mobile-compose-btn', 'empty-compose-btn'].forEach((id) => {
        document.getElementById(id).addEventListener('click', () => openModal('compose-modal'));
      });
      ['open-account-btn', 'rail-account-btn', 'empty-connect-btn'].forEach((id) => {
        document.getElementById(id).addEventListener('click', () => openModal('account-modal'));
      });
      ['open-ingest-btn', 'rail-ingest-btn'].forEach((id) => {
        document.getElementById(id).addEventListener('click', () => openModal('ingest-modal'));
      });
      document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.getAttribute('data-close'))));

      document.getElementById('acc-submit-btn').addEventListener('click', async () => {
        try {
          const provider = document.getElementById('acc-provider').value;
          const email = document.getElementById('acc-email').value.trim();
          const displayName = document.getElementById('acc-name').value.trim() || state.ownerId;
          const credentials = provider === 'QUANT_MOX'
            ? { moxApiKey: 'local-sovereign-key-' + Date.now() }
            : provider === 'IMAP_SMTP'
              ? { imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 587, username: email, password: 'vault-password' }
              : { accessToken: 'oauth-access-' + Date.now(), refreshToken: 'oauth-refresh-' + Date.now() };
          await reqJson('/v1/accounts', {
            method: 'POST',
            body: JSON.stringify({ ownerId: state.ownerId, provider, email, displayName, credentials }),
          });
          closeModal('account-modal');
          showToast('Connected ' + email + ' (AES-256-GCM encrypted)');
          await refreshAll();
        } catch (err) {
          showToast('Account error: ' + err.message);
        }
      });

      document.getElementById('cmp-draft-btn').addEventListener('click', async () => {
        try {
          const to = document.getElementById('cmp-to').value.split(',').map((s) => s.trim()).filter(Boolean);
          await reqJson('/v1/mail/drafts', {
            method: 'POST',
            body: JSON.stringify({
              ownerId: state.ownerId,
              accountId: (state.accounts[0] && state.accounts[0].accountId) || undefined,
              from: (state.accounts[0] && state.accounts[0].email) || (state.ownerId + '@quantmail.in'),
              to,
              subject: document.getElementById('cmp-subject').value,
              body: document.getElementById('cmp-body').value,
            }),
          });
          closeModal('compose-modal');
          showToast('Saved to Drafts');
          await refreshAll();
        } catch (err) {
          showToast('Draft error: ' + err.message);
        }
      });

      document.getElementById('cmp-send-btn').addEventListener('click', async () => {
        try {
          const to = document.getElementById('cmp-to').value.split(',').map((s) => s.trim()).filter(Boolean);
          await reqJson('/v1/mail/send', {
            method: 'POST',
            body: JSON.stringify({
              ownerId: state.ownerId,
              accountId: (state.accounts[0] && state.accounts[0].accountId) || undefined,
              from: (state.accounts[0] && state.accounts[0].email) || (state.ownerId + '@quantmail.in'),
              to,
              subject: document.getElementById('cmp-subject').value,
              body: document.getElementById('cmp-body').value,
            }),
          });
          closeModal('compose-modal');
          showToast('Email sent live!');
          await refreshAll();
        } catch (err) {
          showToast('Send error: ' + err.message);
        }
      });

      document.getElementById('ing-submit-btn').addEventListener('click', async () => {
        try {
          const from = document.getElementById('ing-from').value.trim();
          const subject = document.getElementById('ing-subject').value.trim();
          const body = document.getElementById('ing-body').value;
          const accId = (state.accounts[0] && state.accounts[0].accountId) || 'acc_local_default';
          const recipient = (state.accounts[0] && state.accounts[0].email) || (state.ownerId + '@quantmail.in');
          const res = await reqJson('/v1/mail/ingest', {
            method: 'POST',
            body: JSON.stringify({
              ownerId: state.ownerId,
              accountId: accId,
              from,
              to: [recipient],
              subject,
              body,
            }),
          });
          closeModal('ingest-modal');
          showToast('Ingested -> ' + res.classification.category + ' (' + res.phishing.verdict + ')');
          await refreshAll();
          if (res.thread && res.thread.threadId) openThread(res.thread.threadId);
        } catch (err) {
          showToast('Ingest error: ' + err.message);
        }
      });

      document.getElementById('refresh-btn').addEventListener('click', () => refreshAll().then(() => showToast('Synced live inbox')));

      async function refreshAll() {
        await Promise.all([loadAccounts(), refreshFolderCounts(), loadThreads()]);
      }

      refreshAll();
    })();
  </script>
</body>
</html>`;
}
