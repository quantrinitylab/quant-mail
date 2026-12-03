'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { SUITE_MODULES, type SuiteModule } from '@/lib/app-shell';
import { MODULE_LABEL, ModuleIcon } from './icons';

interface TopBarProps {
  module: SuiteModule;
  userName: string;
  email: string;
  avatarLabel: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  onToggleNav?: () => void;
  onOpenSettings: () => void;
  onOpenNotifications?: () => void;
  onSignOut: () => void;
  onOpenPalette?: () => void;
  onSelectModule?: (module: SuiteModule) => void;
  /** Replaces the built-in avatar flyout (e.g. the account switcher). */
  accountSlot?: ReactNode;
}

function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, ref, close]);
}

// The shell search box searches mail from every module (module apps have no query input yet).
const SEARCH_PLACEHOLDER: Record<SuiteModule, string> = {
  mail: 'Search mail',
  calendar: 'Search mail',
  people: 'Search mail',
  files: 'Search mail',
};

function WaffleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden focusable="false">
      {[2, 8, 14].flatMap((y) =>
        [2, 8, 14].map((x) => <rect key={`${x}-${y}`} x={x - 1} y={y - 1} width="3" height="3" rx="0.6" fill="currentColor" />),
      )}
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden focusable="false">
      <circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden focusable="false">
      <path
        d="M9 2.5a4.5 4.5 0 0 0-4.5 4.5v2.6L3.2 12.2a.6.6 0 0 0 .5.9h10.6a.6.6 0 0 0 .5-.9l-1.3-2.6V7A4.5 4.5 0 0 0 9 2.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M7.2 14.6a1.9 1.9 0 0 0 3.6 0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden focusable="false">
      <circle cx="9" cy="9" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M9 1.8v2M9 14.2v2M1.8 9h2M14.2 9h2M3.9 3.9l1.4 1.4M12.7 12.7l1.4 1.4M3.9 14.1l1.4-1.4M12.7 5.3l1.4-1.4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden focusable="false">
      <path d="M3 5h12M3 9h12M3 13h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export default function TopBar({
  module,
  userName,
  email,
  avatarLabel,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  onToggleNav,
  onOpenSettings,
  onOpenNotifications,
  onSignOut,
  onOpenPalette,
  onSelectModule,
  accountSlot,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const launcherRef = useRef<HTMLDivElement | null>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const closeLauncher = useCallback(() => setLauncherOpen(false), []);
  useDismiss(menuOpen, menuRef, closeMenu);
  useDismiss(launcherOpen, launcherRef, closeLauncher);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSearchSubmit(searchValue.trim());
  };

  return (
    <header className="qm-topbar" role="banner">
      <div className="qm-topbar-start">
        {onToggleNav ? (
          <button type="button" className="qm-topbar-btn qm-topbar-menu" onClick={onToggleNav} aria-label="Toggle navigation" title="Navigation">
            <MenuIcon />
          </button>
        ) : null}
        <div className="qm-launcher" ref={launcherRef}>
          <button
            type="button"
            className="qm-topbar-btn qm-topbar-waffle"
            onClick={() => setLauncherOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={launcherOpen}
            aria-label="App launcher"
            title="App launcher"
          >
            <WaffleIcon />
          </button>
          {launcherOpen ? (
            <div className="qm-launcher-menu" role="menu" aria-label="Apps">
              <div className="qm-launcher-title">Apps</div>
              <div className="qm-launcher-grid">
                {SUITE_MODULES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="menuitem"
                    className={`qm-launcher-item${item === module ? ' active' : ''}`}
                    onClick={() => {
                      setLauncherOpen(false);
                      onSelectModule?.(item);
                    }}
                  >
                    <span className="qm-launcher-icon">
                      <ModuleIcon module={item} size={22} />
                    </span>
                    <span>{MODULE_LABEL[item]}</span>
                  </button>
                ))}
              </div>
              {onOpenPalette ? (
                <button
                  type="button"
                  role="menuitem"
                  className="qm-me-item"
                  onClick={() => {
                    setLauncherOpen(false);
                    onOpenPalette();
                  }}
                >
                  Command palette
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <span className="qm-wordmark">QuantMail</span>
      </div>

      <form className="qm-topbar-search" role="search" onSubmit={submit}>
        <span className="qm-topbar-search-icon">
          <SearchIcon />
        </span>
        <input
          id="qm-top-search"
          type="search"
          value={searchValue}
          placeholder={SEARCH_PLACEHOLDER[module]}
          aria-label={SEARCH_PLACEHOLDER[module]}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onSearchChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              onSearchChange('');
              onSearchSubmit('');
              (event.target as HTMLInputElement).blur();
            }
          }}
        />
      </form>

      <div className="qm-topbar-end">
        <button
          type="button"
          className="qm-topbar-btn"
          onClick={onOpenNotifications}
          aria-label="Notifications"
          title="Notifications"
        >
          <BellIcon />
        </button>
        <button type="button" className="qm-topbar-btn" onClick={onOpenSettings} aria-label="Settings" title="Settings">
          <GearIcon />
        </button>
        {accountSlot ? (
          <div className="qm-me qm-me-slot">{accountSlot}</div>
        ) : (
        <div className="qm-me" ref={menuRef}>
          <button
            type="button"
            className="qm-me-btn"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Account manager for ${userName || email}`}
            title={userName || email}
          >
            <span className="qm-me-avatar" aria-hidden>
              {avatarLabel}
            </span>
          </button>
          {menuOpen ? (
            <div className="qm-me-menu" role="menu" aria-label="Account">
              <div className="qm-me-head">
                <span className="qm-me-avatar lg" aria-hidden>
                  {avatarLabel}
                </span>
                <span className="qm-me-meta">
                  <span className="qm-me-name">{userName || email}</span>
                  <span className="qm-me-email">{email}</span>
                </span>
              </div>
              <button
                type="button"
                role="menuitem"
                className="qm-me-item"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSettings();
                }}
              >
                Settings
              </button>
              <button
                type="button"
                role="menuitem"
                className="qm-me-item"
                onClick={() => {
                  setMenuOpen(false);
                  onSignOut();
                }}
              >
                Sign out
              </button>
            </div>
          ) : null}
        </div>
        )}
      </div>
    </header>
  );
}
