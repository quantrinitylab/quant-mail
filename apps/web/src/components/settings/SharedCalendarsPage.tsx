'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar as CalendarIcon, Loader2, Trash2, UserPlus } from 'lucide-react';
import {
  addCalendarShare,
  describeCalendarError,
  isValidEmail,
  listCalendars,
  removeCalendarShare,
  type Calendar,
  type SharePermission,
} from '@/lib/api-calendar';
import { LoadError, Loading } from './parts';

const PERMISSION_LABEL: Record<SharePermission, string> = {
  view: 'Can view',
  edit: 'Can edit',
};

function swatch(color: string | undefined): string {
  return `var(--qm-cal-${color ?? 'blue'})`;
}

export default function SharedCalendarsPage({
  showToast,
}: {
  showToast: (text: string, kind?: 'ok' | 'error') => void;
}) {
  const [calendars, setCalendars] = useState<Calendar[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [email, setEmail] = useState('');
  const [permission, setPermission] = useState<SharePermission>('view');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setCalendars(await listCalendars());
    } catch (err) {
      setLoadError(describeCalendarError(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const mine = useMemo(() => (calendars ?? []).filter((c) => !c.shared), [calendars]);
  const sharedWithMe = useMemo(() => (calendars ?? []).filter((c) => c.shared), [calendars]);

  useEffect(() => {
    if (mine.length > 0 && !mine.some((c) => c.id === selectedId)) {
      setSelectedId((mine.find((c) => c.isDefault) ?? mine[0])!.id);
    }
  }, [mine, selectedId]);

  const selected = mine.find((c) => c.id === selectedId) ?? null;

  const replace = (updated: Calendar) =>
    setCalendars((current) => (current ?? []).map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));

  const add = async () => {
    if (!selected) return;
    const value = email.trim().toLowerCase();
    if (!isValidEmail(value)) {
      setFormError('Enter a valid email address.');
      return;
    }
    setFormError(null);
    setBusy('add');
    try {
      replace(await addCalendarShare(selected, value, permission));
      setEmail('');
      showToast(`Shared with ${value}`);
    } catch (err) {
      setFormError(describeCalendarError(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (target: string) => {
    if (!selected) return;
    setFormError(null);
    setBusy(`remove:${target}`);
    try {
      replace(await removeCalendarShare(selected, target));
      showToast(`Stopped sharing with ${target}`);
    } catch (err) {
      setFormError(describeCalendarError(err));
    } finally {
      setBusy(null);
    }
  };

  const changePermission = async (target: string, next: SharePermission) => {
    if (!selected) return;
    setFormError(null);
    setBusy(`perm:${target}`);
    try {
      replace(await addCalendarShare(selected, target, next));
    } catch (err) {
      setFormError(describeCalendarError(err));
    } finally {
      setBusy(null);
    }
  };

  if (loadError) return <LoadError text={loadError} onRetry={() => void load()} />;
  if (!calendars) return <Loading text="Loading calendars…" />;

  return (
    <>
      <h3 className="qs-section-title">Share a calendar</h3>
      {mine.length === 0 ? (
        <div className="qs-empty">
          <CalendarIcon aria-hidden />
          <strong>No calendars yet</strong>
          Create a calendar in Calendar, then come back to share it.
        </div>
      ) : (
        <>
          <label className="qs-field" style={{ maxWidth: 360 }}>
            <span>Calendar</span>
            <select className="qs-select" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
              {mine.map((calendar) => (
                <option key={calendar.id} value={calendar.id}>
                  {calendar.name}
                </option>
              ))}
            </select>
          </label>

          <form
            className="qs-inline qs-share-form"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <input
              className="qs-input"
              type="email"
              inputMode="email"
              autoComplete="off"
              placeholder="name@example.com"
              aria-label="Email address to share with"
              aria-invalid={Boolean(formError) && !isValidEmail(email)}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (formError) setFormError(null);
              }}
            />
            <select
              className="qs-select"
              aria-label="Permission"
              value={permission}
              onChange={(event) => setPermission(event.target.value as SharePermission)}
            >
              <option value="view">{PERMISSION_LABEL.view}</option>
              <option value="edit">{PERMISSION_LABEL.edit}</option>
            </select>
            <button type="submit" className="qs-btn primary" disabled={!email.trim() || busy === 'add'}>
              {busy === 'add' ? <Loader2 className="qs-spin" aria-hidden /> : <UserPlus aria-hidden />}
              Share
            </button>
          </form>
          {formError ? (
            <div className="qs-field-error" role="alert" style={{ marginTop: 8 }}>
              {formError}
            </div>
          ) : null}

          {selected && (selected.shares ?? []).length === 0 ? (
            <div className="qs-empty">
              <strong>Not shared with anyone</strong>
              Only you can see “{selected.name}”.
            </div>
          ) : null}
          {selected && (selected.shares ?? []).length > 0 ? (
            <table className="qs-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Permission</th>
                  <th className="actions">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {selected.shares.map((share) => (
                  <tr key={share.email}>
                    <td>{share.email}</td>
                    <td>
                      <select
                        className="qs-select"
                        aria-label={`Permission for ${share.email}`}
                        value={share.permission}
                        disabled={busy === `perm:${share.email}`}
                        onChange={(event) => void changePermission(share.email, event.target.value as SharePermission)}
                      >
                        <option value="view">{PERMISSION_LABEL.view}</option>
                        <option value="edit">{PERMISSION_LABEL.edit}</option>
                      </select>
                    </td>
                    <td className="actions">
                      <button
                        type="button"
                        className="qs-icon-btn"
                        aria-label={`Stop sharing with ${share.email}`}
                        disabled={busy === `remove:${share.email}`}
                        onClick={() => void remove(share.email)}
                      >
                        <Trash2 aria-hidden />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      )}

      <h3 className="qs-section-title">Calendars shared with me</h3>
      {sharedWithMe.length === 0 ? (
        <div className="qs-empty">
          <strong>Nothing shared with you</strong>
          Calendars other people share with you appear here and in Calendar.
        </div>
      ) : (
        <ul className="qs-plain-list" aria-label="Calendars shared with me">
          {sharedWithMe.map((calendar) => (
            <li key={calendar.id} className="qs-account-row">
              <span className="qs-cal-dot" style={{ background: swatch(calendar.color) }} aria-hidden />
              <div className="meta">
                <div>{calendar.name}</div>
                <div>{calendar.ownerName ? `Shared by ${calendar.ownerName}` : 'Shared with you'}</div>
              </div>
              <span className="qs-status off">{PERMISSION_LABEL[calendar.permission ?? 'view']}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
