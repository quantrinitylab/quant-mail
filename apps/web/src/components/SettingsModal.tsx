'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  Database,
  Download,
  Loader2,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Palette,
  Pencil,
  Plus,
  Sun,
  Tag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { getStoredUser, type AuthUser } from '@/lib/api';
import { resolveHoverActions, shortcutsEnabled } from '@/lib/api-mail';
import {
  applyThemePrefs,
  blockSender,
  createLabel,
  deleteLabel,
  downloadExport,
  errorMessage,
  fetchPrefs,
  isNotAvailable,
  LABEL_COLORS,
  listBlockedSenders,
  listLabels,
  QUANT_DOMAIN,
  readThemePrefs,
  savePrefs,
  unblockSender,
  updateLabel,
  type BlockedSender,
  type HoverActionKey,
  type Label,
  type LabelColor,
  type MailPrefs,
  type ThemeMode,
  type ThemePrefs,
} from '@/lib/api-settings';

type Section = 'account' | 'appearance' | 'mail' | 'labels' | 'blocked' | 'data';

const SECTIONS: Array<{ key: Section; label: string; icon: typeof User }> = [
  { key: 'account', label: 'Account', icon: User },
  { key: 'appearance', label: 'Appearance', icon: Palette },
  { key: 'mail', label: 'Mail', icon: Mail },
  { key: 'labels', label: 'Labels', icon: Tag },
  { key: 'blocked', label: 'Blocked senders', icon: Ban },
  { key: 'data', label: 'Data', icon: Database },
];

const THEMES: Array<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

const UNDO_OPTIONS = [0, 5, 10, 20, 30];

const HOVER_OPTIONS: Array<{ key: HoverActionKey; label: string }> = [
  { key: 'archive', label: 'Archive' },
  { key: 'trash', label: 'Delete' },
  { key: 'read', label: 'Read / unread' },
  { key: 'snooze', label: 'Snooze' },
  { key: 'label', label: 'Label' },
  { key: 'flag', label: 'Flag' },
];

export interface SettingsAccount {
  accountId: string;
  email: string;
  displayName: string;
  provider?: string;
  status?: string;
}

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeAccountEmail: string;
  accounts: SettingsAccount[];
  onSignOut?: () => void;
  onAddAccount?: () => void;
  /** Called with the server's merged prefs after every successful save. */
  onPrefsChange?: (prefs: MailPrefs) => void;
  /** Called after a label is created, renamed, recoloured or deleted. */
  onLabelsChange?: () => void;
}

interface Toast {
  text: string;
  kind: 'ok' | 'error';
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase() || '?';
}

function labelColorKey(color: string | undefined): LabelColor {
  return (LABEL_COLORS as readonly string[]).includes(color ?? '') ? (color as LabelColor) : 'accent';
}

function providerName(provider: string | undefined): string {
  switch (provider) {
    case 'QUANT_MOX':
      return 'QuantMail';
    case 'GMAIL_OAUTH':
      return 'Gmail';
    case 'OUTLOOK_GRAPH':
      return 'Outlook';
    case 'CUSTOM_IMAP':
      return 'IMAP';
    default:
      return 'Mailbox';
  }
}

function Row({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return (
    <div className="qs-row">
      <div className="qs-row-text">
        <div className="qs-row-title">{title}</div>
        {desc ? <div className="qs-row-desc">{desc}</div> : null}
      </div>
      {children ? <div className="qs-row-control">{children}</div> : null}
    </div>
  );
}

function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="qs-switch"
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}

function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="qs-banner error" role="alert">
      <AlertCircle aria-hidden />
      <span>{text}</span>
      <button type="button" className="qs-btn sm" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <div className="qs-loading" role="status">
      <Loader2 size={16} className="qs-spin" aria-hidden />
      {text}
    </div>
  );
}

export default function SettingsModal({
  isOpen,
  onClose,
  activeAccountEmail,
  accounts,
  onSignOut,
  onAddAccount,
  onPrefsChange,
  onLabelsChange,
}: SettingsModalProps) {
  const [section, setSection] = useState<Section>('account');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [theme, setTheme] = useState<ThemePrefs>({ theme: 'system', highContrast: false });

  const [prefs, setPrefs] = useState<MailPrefs | null>(null);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [savingPref, setSavingPref] = useState(false);

  const [labels, setLabels] = useState<Label[] | null>(null);
  const [labelsError, setLabelsError] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [newLabelColor, setNewLabelColor] = useState<LabelColor>('accent');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<LabelColor>('accent');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [blocked, setBlocked] = useState<BlockedSender[] | null>(null);
  const [blockedError, setBlockedError] = useState<string | null>(null);
  const [newBlocked, setNewBlocked] = useState('');

  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    setToast({ text, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const loadPrefs = useCallback(async () => {
    setPrefsError(null);
    try {
      const loaded = await fetchPrefs();
      setPrefs(loaded);
      // The server is the source of truth; bring this device in line with it.
      if (loaded.theme || typeof loaded.highContrast === 'boolean') {
        setTheme(applyThemePrefs({ theme: loaded.theme, highContrast: loaded.highContrast }));
      }
    } catch (err) {
      setPrefsError(errorMessage(err, 'Couldn’t load your preferences.'));
    }
  }, []);

  const loadLabels = useCallback(async () => {
    setLabelsError(null);
    try {
      setLabels(await listLabels());
    } catch (err) {
      if (isNotAvailable(err)) setLabels([]);
      else setLabelsError(errorMessage(err, 'Couldn’t load labels.'));
    }
  }, []);

  const loadBlocked = useCallback(async () => {
    setBlockedError(null);
    try {
      setBlocked(await listBlockedSenders());
    } catch (err) {
      if (isNotAvailable(err)) setBlocked([]);
      else setBlockedError(errorMessage(err, 'Couldn’t load blocked senders.'));
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setUser(getStoredUser());
    setTheme(readThemePrefs());
    setEditingId(null);
    setConfirmDeleteId(null);
    void loadPrefs();
    void loadLabels();
    void loadBlocked();
    window.setTimeout(() => dialogRef.current?.focus(), 0);
  }, [isOpen, loadBlocked, loadLabels, loadPrefs]);

  const savePref = useCallback(
    async (patch: Partial<MailPrefs>) => {
      const previous = prefs;
      setPrefs((current) => ({ ...(current ?? {}), ...patch }));
      setSavingPref(true);
      try {
        const saved = await savePrefs(patch);
        const merged = { ...(previous ?? {}), ...saved };
        setPrefs(merged);
        onPrefsChange?.(merged);
        showToast('Saved');
      } catch (err) {
        setPrefs(previous);
        showToast(errorMessage(err, 'Couldn’t save that setting.'), 'error');
      } finally {
        setSavingPref(false);
      }
    },
    [onPrefsChange, prefs, showToast],
  );

  const chooseTheme = useCallback(
    (next: Partial<ThemePrefs>) => {
      setTheme(applyThemePrefs(next));
      void savePref(next);
    },
    [savePref],
  );

  const toggleHoverAction = useCallback(
    (key: HoverActionKey) => {
      const current = resolveHoverActions(prefs);
      const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
      if (next.length === 0) {
        showToast('Keep at least one hover action.', 'error');
        return;
      }
      const ordered = HOVER_OPTIONS.map((o) => o.key).filter((k) => next.includes(k));
      void savePref({ hoverActions: ordered });
    },
    [prefs, savePref, showToast],
  );

  const addLabel = useCallback(async () => {
    const name = newLabel.trim();
    if (!name) return;
    setBusy('label:new');
    try {
      const created = await createLabel({ name, color: newLabelColor });
      setLabels((current) => [...(current ?? []), created]);
      setNewLabel('');
      onLabelsChange?.();
      showToast(`Label “${created.name}” created`);
    } catch (err) {
      showToast(errorMessage(err, 'Couldn’t create the label.'), 'error');
    } finally {
      setBusy(null);
    }
  }, [newLabel, newLabelColor, onLabelsChange, showToast]);

  const saveLabelEdit = useCallback(
    async (label: Label) => {
      const name = editName.trim();
      if (!name) return;
      setBusy(`label:${label.id}`);
      try {
        const updated = await updateLabel(label.id, { name, color: editColor });
        setLabels((current) =>
          (current ?? []).map((l) => (l.id === label.id ? (updated ?? { ...l, name, color: editColor }) : l)),
        );
        setEditingId(null);
        onLabelsChange?.();
        showToast('Label updated');
      } catch (err) {
        showToast(errorMessage(err, 'Couldn’t update the label.'), 'error');
      } finally {
        setBusy(null);
      }
    },
    [editColor, editName, onLabelsChange, showToast],
  );

  const removeLabel = useCallback(
    async (label: Label) => {
      setBusy(`label:${label.id}`);
      try {
        await deleteLabel(label.id);
        setLabels((current) => (current ?? []).filter((l) => l.id !== label.id));
        setConfirmDeleteId(null);
        onLabelsChange?.();
        showToast(`Label “${label.name}” deleted`);
      } catch (err) {
        showToast(errorMessage(err, 'Couldn’t delete the label.'), 'error');
      } finally {
        setBusy(null);
      }
    },
    [onLabelsChange, showToast],
  );

  const addBlocked = useCallback(async () => {
    const value = newBlocked.trim();
    if (!value) return;
    setBusy('blocked:new');
    try {
      await blockSender(value);
      setNewBlocked('');
      await loadBlocked();
      showToast(`Blocked ${value.toLowerCase()}`);
    } catch (err) {
      showToast(errorMessage(err, 'Couldn’t block that sender.'), 'error');
    } finally {
      setBusy(null);
    }
  }, [loadBlocked, newBlocked, showToast]);

  const removeBlocked = useCallback(
    async (address: string) => {
      setBusy(`blocked:${address}`);
      try {
        await unblockSender(address);
        setBlocked((current) => (current ?? []).filter((b) => b.address !== address));
        showToast(`Unblocked ${address}`);
      } catch (err) {
        showToast(errorMessage(err, 'Couldn’t unblock that sender.'), 'error');
      } finally {
        setBusy(null);
      }
    },
    [showToast],
  );

  const exportData = useCallback(async () => {
    setBusy('export');
    try {
      await downloadExport();
      showToast('Export downloaded');
    } catch (err) {
      showToast(errorMessage(err, 'Couldn’t export your data.'), 'error');
    } finally {
      setBusy(null);
    }
  }, [showToast]);

  const onBackdrop = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) onClose();
    },
    [onClose],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (editingId) setEditingId(null);
      else if (confirmDeleteId) setConfirmDeleteId(null);
      else onClose();
    },
    [confirmDeleteId, editingId, onClose],
  );

  if (!isOpen) return null;

  const handle = user?.handle ?? '';
  const displayName = user?.name || handle || 'Your account';
  const address = activeAccountEmail || (handle ? `${handle}@${QUANT_DOMAIN}` : '');
  const recovery = user?.email && user.email.toLowerCase() !== address.toLowerCase() ? user.email : '';
  const active = SECTIONS.find((s) => s.key === section) ?? SECTIONS[0];
  const hoverActions = resolveHoverActions(prefs);
  const undoSeconds = typeof prefs?.undoSendSeconds === 'number' ? prefs.undoSendSeconds : 5;
  const prefsPending = !prefs && !prefsError;

  const renderAccount = () => (
    <>
      <div className="qs-account-row">
        <span className="qs-avatar lg" aria-hidden>
          {initialsOf(displayName)}
        </span>
        <div className="meta">
          <div>{displayName}</div>
          <div>{address || 'No address'}</div>
        </div>
      </div>
      <Row title="QuantMail address" desc="People send mail to this address.">
        <span className="qs-row-desc">{address || '—'}</span>
      </Row>
      {recovery ? (
        <Row title="Recovery email" desc="Used to verify it’s you if you lose access.">
          <span className="qs-row-desc">{recovery}</span>
        </Row>
      ) : null}

      <h3 className="qs-subtitle">Mail accounts</h3>
      {accounts.length === 0 ? (
        <div className="qs-empty">No mail accounts connected.</div>
      ) : (
        accounts.map((account) => (
          <div className="qs-account-row" key={account.accountId}>
            <span className="qs-avatar" aria-hidden>
              {initialsOf(account.displayName || account.email)}
            </span>
            <div className="meta">
              <div>{account.email}</div>
              <div>{providerName(account.provider)}</div>
            </div>
            {account.status && account.status !== 'CONNECTED' ? (
              <span className="qs-status error">{account.status === 'SYNC_ERROR' ? 'Sync error' : 'Disconnected'}</span>
            ) : null}
          </div>
        ))
      )}
      {onAddAccount ? (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="qs-btn" onClick={onAddAccount}>
            <Plus aria-hidden />
            Add account
          </button>
        </div>
      ) : null}
    </>
  );

  const renderAppearance = () => (
    <>
      <div className="qs-row stack">
        <div className="qs-row-text">
          <div className="qs-row-title">Theme</div>
          <div className="qs-row-desc">System follows your device’s light or dark setting.</div>
        </div>
        <div className="qs-theme-tiles" role="group" aria-label="Theme">
          {THEMES.map((option) => {
            const Icon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                className="qs-theme-tile"
                aria-pressed={theme.theme === option.value}
                onClick={() => chooseTheme({ theme: option.value })}
              >
                <span className={`qs-theme-preview ${option.value}`} aria-hidden>
                  <i />
                  <b />
                </span>
                <span className="qs-inline">
                  <Icon size={14} aria-hidden />
                  {option.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <Row title="High contrast" desc="Stronger text and borders.">
        <Switch
          label="High contrast"
          checked={theme.highContrast}
          onChange={(next) => chooseTheme({ highContrast: next })}
        />
      </Row>
    </>
  );

  const renderMail = () => {
    if (prefsError) return <LoadError text={prefsError} onRetry={() => void loadPrefs()} />;
    if (prefsPending) return <Loading text="Loading preferences…" />;
    return (
      <>
        <Row title="Undo send" desc="How long you have to cancel a message after pressing Send.">
          <select
            className="qs-select"
            aria-label="Undo send window"
            value={undoSeconds}
            disabled={savingPref}
            onChange={(event) => void savePref({ undoSendSeconds: Number(event.target.value) })}
          >
            {UNDO_OPTIONS.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds === 0 ? 'Off' : `${seconds} seconds`}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Keyboard shortcuts" desc="Press ? in the inbox to see them.">
          <Switch
            label="Keyboard shortcuts"
            checked={shortcutsEnabled(prefs)}
            disabled={savingPref}
            onChange={(next) => void savePref({ shortcuts: next })}
          />
        </Row>
        <div className="qs-row stack">
          <div className="qs-row-text">
            <div className="qs-row-title">Hover actions</div>
            <div className="qs-row-desc">Buttons shown when you point at a message in the list.</div>
          </div>
          <div className="qs-chips" role="group" aria-label="Hover actions">
            {HOVER_OPTIONS.map((option) => {
              const on = hoverActions.includes(option.key);
              return (
                <button
                  key={option.key}
                  type="button"
                  className="qs-chip"
                  aria-pressed={on}
                  disabled={savingPref}
                  onClick={() => toggleHoverAction(option.key)}
                >
                  {on ? <Check aria-hidden /> : null}
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </>
    );
  };

  const renderSwatches = (value: LabelColor, onPick: (c: LabelColor) => void, group: string) => (
    <div className="qs-swatches" role="group" aria-label={group}>
      {LABEL_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-pressed={value === color}
          aria-label={color === 'mox' ? 'orange' : color}
          className="qs-swatch"
          data-color={color}
          onClick={() => onPick(color)}
        />
      ))}
    </div>
  );

  const renderLabels = () => (
    <>
      <form
        className="qs-panel"
        onSubmit={(event) => {
          event.preventDefault();
          void addLabel();
        }}
      >
        <div className="qs-inline">
          <input
            className="qs-input"
            placeholder="New label name"
            aria-label="New label name"
            maxLength={64}
            value={newLabel}
            onChange={(event) => setNewLabel(event.target.value)}
          />
          <button type="submit" className="qs-btn primary" disabled={!newLabel.trim() || busy === 'label:new'}>
            {busy === 'label:new' ? <Loader2 className="qs-spin" aria-hidden /> : <Plus aria-hidden />}
            Create
          </button>
        </div>
        {renderSwatches(newLabelColor, setNewLabelColor, 'New label colour')}
      </form>

      {labelsError ? <LoadError text={labelsError} onRetry={() => void loadLabels()} /> : null}
      {!labels && !labelsError ? <Loading text="Loading labels…" /> : null}
      {labels && labels.length === 0 ? (
        <div className="qs-empty">
          <Tag aria-hidden />
          <strong>No labels yet</strong>
          Labels help you group mail across folders.
        </div>
      ) : null}
      {labels && labels.length > 0 ? (
        <table className="qs-table">
          <thead>
            <tr>
              <th>Label</th>
              <th className="actions">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {labels.map((label) => {
              const rowBusy = busy === `label:${label.id}`;
              if (editingId === label.id) {
                return (
                  <tr key={label.id}>
                    <td colSpan={2}>
                      <form
                        className="qs-inline"
                        style={{ flexWrap: 'wrap' }}
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveLabelEdit(label);
                        }}
                      >
                        <input
                          className="qs-input"
                          aria-label="Label name"
                          maxLength={64}
                          autoFocus
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                        />
                        {renderSwatches(editColor, setEditColor, 'Label colour')}
                        <button type="submit" className="qs-btn sm primary" disabled={!editName.trim() || rowBusy}>
                          Save
                        </button>
                        <button type="button" className="qs-btn sm ghost" onClick={() => setEditingId(null)}>
                          Cancel
                        </button>
                      </form>
                    </td>
                  </tr>
                );
              }
              return (
                <tr key={label.id}>
                  <td>
                    <span className="qs-label-pill" data-color={labelColorKey(label.color)}>
                      {label.name}
                    </span>
                  </td>
                  <td className="actions">
                    {confirmDeleteId === label.id ? (
                      <span className="qs-confirm">
                        Delete this label?
                        <button
                          type="button"
                          className="qs-btn sm danger solid"
                          disabled={rowBusy}
                          onClick={() => void removeLabel(label)}
                        >
                          Delete
                        </button>
                        <button type="button" className="qs-btn sm ghost" onClick={() => setConfirmDeleteId(null)}>
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <span className="qs-inline">
                        <button
                          type="button"
                          className="qs-icon-btn"
                          aria-label={`Edit ${label.name}`}
                          onClick={() => {
                            setEditingId(label.id);
                            setEditName(label.name);
                            setEditColor(labelColorKey(label.color));
                            setConfirmDeleteId(null);
                          }}
                        >
                          <Pencil aria-hidden />
                        </button>
                        <button
                          type="button"
                          className="qs-icon-btn"
                          aria-label={`Delete ${label.name}`}
                          onClick={() => {
                            setConfirmDeleteId(label.id);
                            setEditingId(null);
                          }}
                        >
                          <Trash2 aria-hidden />
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </>
  );

  const renderBlocked = () => (
    <>
      <div className="qs-row-desc" style={{ marginTop: 12 }}>
        Mail from these addresses or domains goes straight to Spam.
      </div>
      <form
        className="qs-inline"
        style={{ marginTop: 12 }}
        onSubmit={(event) => {
          event.preventDefault();
          void addBlocked();
        }}
      >
        <input
          className="qs-input"
          placeholder="name@example.com or example.com"
          aria-label="Address or domain to block"
          value={newBlocked}
          onChange={(event) => setNewBlocked(event.target.value)}
        />
        <button type="submit" className="qs-btn" disabled={!newBlocked.trim() || busy === 'blocked:new'}>
          {busy === 'blocked:new' ? <Loader2 className="qs-spin" aria-hidden /> : <Ban aria-hidden />}
          Block
        </button>
      </form>
      {blockedError ? <LoadError text={blockedError} onRetry={() => void loadBlocked()} /> : null}
      {!blocked && !blockedError ? <Loading text="Loading blocked senders…" /> : null}
      {blocked && blocked.length === 0 ? (
        <div className="qs-empty">
          <Ban aria-hidden />
          <strong>No blocked senders</strong>
          You can also block someone from a message’s menu.
        </div>
      ) : null}
      {blocked && blocked.length > 0 ? (
        <table className="qs-table">
          <thead>
            <tr>
              <th>Address or domain</th>
              <th className="actions">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {blocked.map((entry) => (
              <tr key={entry.address}>
                <td>{entry.address}</td>
                <td className="actions">
                  <button
                    type="button"
                    className="qs-btn sm"
                    disabled={busy === `blocked:${entry.address}`}
                    onClick={() => void removeBlocked(entry.address)}
                  >
                    Unblock
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );

  const renderData = () => (
    <>
      <Row title="Export your data" desc="Download your messages, labels and settings as a JSON file.">
        <button type="button" className="qs-btn" disabled={busy === 'export'} onClick={() => void exportData()}>
          {busy === 'export' ? <Loader2 className="qs-spin" aria-hidden /> : <Download aria-hidden />}
          Export
        </button>
      </Row>
      {onSignOut ? (
        <Row title="Sign out" desc="Sign out of QuantMail on this device.">
          <button type="button" className="qs-btn danger" onClick={onSignOut}>
            <LogOut aria-hidden />
            Sign out
          </button>
        </Row>
      ) : null}
    </>
  );

  const body: Record<Section, () => ReactNode> = {
    account: renderAccount,
    appearance: renderAppearance,
    mail: renderMail,
    labels: renderLabels,
    blocked: renderBlocked,
    data: renderData,
  };

  return (
    <div className="qs-overlay" onMouseDown={onBackdrop} onKeyDown={onKeyDown}>
      <div
        className="qs-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="qs-settings-title"
        ref={dialogRef}
        tabIndex={-1}
      >
        <nav className="qs-nav" aria-label="Settings sections">
          <div className="qs-nav-group">Settings</div>
          {SECTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className="qs-nav-item"
                aria-current={section === item.key ? 'page' : undefined}
                onClick={() => setSection(item.key)}
              >
                <Icon aria-hidden />
                {item.label}
              </button>
            );
          })}
          <div className="qs-nav-spacer" />
          {onSignOut ? (
            <button type="button" className="qs-nav-item" onClick={onSignOut}>
              <LogOut aria-hidden />
              Sign out
            </button>
          ) : null}
        </nav>
        <div className="qs-content">
          <button type="button" className="qs-icon-btn qs-close" aria-label="Close settings" onClick={onClose}>
            <X aria-hidden />
          </button>
          <h2 className="qs-title" id="qs-settings-title">
            {active.label}
          </h2>
          {body[section]()}
        </div>
      </div>
      {toast ? (
        <div className={`qs-toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.kind === 'error' ? <AlertCircle aria-hidden /> : <Check aria-hidden />}
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
