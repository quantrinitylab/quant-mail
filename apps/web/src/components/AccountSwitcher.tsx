'use client';

/**
 * Sidebar account switcher (Outlook-style). Owned by the W-Settings agent.
 * W-Mail mounts it at the top of the sidebar in MailApp; keep this props
 * contract stable so both agents can work in parallel.
 */
export interface AccountSwitcherProps {
  /** Called after the active account changes (undefined = all/primary). */
  onAccountChange?: (accountId: string | undefined) => void;
  /** Opens the connect-email flow (Settings > Accounts). */
  onAddAccount?: () => void;
  /** Opens Settings. */
  onOpenSettings?: () => void;
  /** Collapsed sidebar renders avatar only. */
  compact?: boolean;
}

export default function AccountSwitcher(_props: AccountSwitcherProps) {
  return null;
}
