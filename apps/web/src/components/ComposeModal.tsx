'use client';

import {
  CalendarClock,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  aiRewrite,
  createDraft,
  type MailAccount,
  type RewriteStyle,
  type SendPayload,
} from '@/lib/api';
import { composeErrorMessage, getComposePrefs, sendComposedMail } from '@/lib/api-compose';
import type { NotifyKind } from './ThreadView';

export interface ComposeAttachment {
  filename: string;
  contentType: string;
  sizeBytes: number;
  contentBase64: string;
}

export interface ComposePrefill {
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  body?: string;
  inReplyTo?: string;
  references?: string[];
  threadId?: string;
  draftId?: string;
  attachments?: ComposeAttachment[];
}

interface ComposeModalProps {
  open: boolean;
  prefill: ComposePrefill | null;
  accounts: MailAccount[];
  defaultFrom: string;
  onClose: () => void;
  onSent: (message: string, undo?: ComposeUndo) => void;
  notify: (message: string, kind?: NotifyKind) => void;
}

/** Describes a held (undo-send) message so the host can offer "Undo". */
export interface ComposeUndo {
  jobId: string;
  seconds: number;
  restore: ComposePrefill;
}

type ScheduleMode = 'now' | 'plus1h' | 'tomorrow' | 'custom';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const REWRITE_STYLES: Array<{ style: RewriteStyle; label: string }> = [
  { style: 'formal', label: 'Formal' },
  { style: 'concise', label: 'Concise' },
  { style: 'friendly', label: 'Friendly' },
  { style: 'elaborate', label: 'Elaborate' },
];

function splitRecipients(value: string): string[] {
  return value
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function tomorrowAtNine(): Date {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date;
}

function toLocalInput(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

export default function ComposeModal({
  open,
  prefill,
  accounts,
  defaultFrom,
  onClose,
  onSent,
  notify,
}: ComposeModalProps) {
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [attachments, setAttachments] = useState<ComposeAttachment[]>([]);
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('now');
  const [customSchedule, setCustomSchedule] = useState(() => toLocalInput(tomorrowAtNine()));
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [sending, setSending] = useState(false);
  const [rewriting, setRewriting] = useState<RewriteStyle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTo((prefill?.to ?? []).join(', '));
    setCc((prefill?.cc ?? []).join(', '));
    setBcc((prefill?.bcc ?? []).join(', '));
    setSubject(prefill?.subject ?? '');
    setBody(prefill?.body ?? '');
    setAttachments(prefill?.attachments ?? []);
    setScheduleMode('now');
    setCustomSchedule(toLocalInput(tomorrowAtNine()));
    setShowCcBcc((prefill?.cc ?? []).length > 0 || (prefill?.bcc ?? []).length > 0);
    setError(null);
    setSending(false);
    setRewriting(null);
  }, [open, prefill]);

  const scheduledAt = useCallback((): string | undefined => {
    if (scheduleMode === 'plus1h') return new Date(Date.now() + 3_600_000).toISOString();
    if (scheduleMode === 'tomorrow') return tomorrowAtNine().toISOString();
    if (scheduleMode === 'custom') {
      const parsed = new Date(customSchedule);
      return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
    }
    return undefined;
  }, [customSchedule, scheduleMode]);

  const buildPayload = useCallback((): SendPayload => {
    const payload: SendPayload = {
      from: defaultFrom || accounts[0]?.email,
      to: splitRecipients(to),
      cc: splitRecipients(cc),
      bcc: splitRecipients(bcc),
      subject: subject.trim(),
      body,
      attachments: attachments.map((attachment) => ({
        filename: attachment.filename,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
        contentBase64: attachment.contentBase64,
      })),
    };
    if ((prefill?.inReplyTo ?? '') !== '') payload.inReplyTo = prefill?.inReplyTo;
    if (prefill?.references && prefill.references.length > 0) payload.references = prefill.references;
    if (prefill?.draftId) payload.draftId = prefill.draftId;
    const schedule = scheduledAt();
    if (schedule) payload.scheduledAt = schedule;
    return payload;
  }, [accounts, attachments, bcc, body, cc, defaultFrom, prefill, scheduledAt, subject, to]);

  const readFiles = useCallback(
    (files: FileList | null) => {
      if (!files) return;
      Array.from(files).forEach((file) => {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          notify(`${file.name} exceeds the 10 MB limit.`, 'error');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const separator = result.indexOf(',');
          const contentBase64 = separator >= 0 ? result.slice(separator + 1) : result;
          setAttachments((current) => [
            ...current,
            {
              filename: file.name,
              contentType: file.type || 'application/octet-stream',
              sizeBytes: file.size,
              contentBase64,
            },
          ]);
        };
        reader.onerror = () => notify(`Could not read ${file.name}.`, 'error');
        reader.readAsDataURL(file);
      });
    },
    [notify],
  );

  const handleSend = useCallback(async () => {
    if (sending) return;
    const payload = buildPayload();
    if (payload.to.length === 0) {
      setError('At least one recipient is required.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      let undoSendSeconds = 0;
      if (!payload.scheduledAt) {
        try {
          undoSendSeconds = (await getComposePrefs()).undoSendSeconds;
        } catch {
          undoSendSeconds = 0;
        }
      }
      const outcome = await sendComposedMail({
        ...payload,
        undoSendSeconds: undoSendSeconds > 0 ? undoSendSeconds : undefined,
      });
      if (outcome.kind === 'pending') {
        onSent('Sending...', {
          jobId: outcome.jobId,
          seconds: undoSendSeconds,
          restore: {
            to: payload.to,
            cc: payload.cc,
            bcc: payload.bcc,
            subject: payload.subject,
            body: payload.body,
            inReplyTo: payload.inReplyTo,
            references: payload.references,
            draftId: payload.draftId,
            threadId: prefill?.threadId,
            attachments: payload.attachments,
          },
        });
      } else if (outcome.kind === 'scheduled' || payload.scheduledAt) {
        const when = payload.scheduledAt ? new Date(payload.scheduledAt).toLocaleString() : null;
        onSent(when ? `Scheduled for ${when}` : 'Scheduled');
      } else {
        onSent('Message sent');
      }
      onClose();
    } catch (cause) {
      setError(composeErrorMessage(cause, 'Send failed'));
    } finally {
      setSending(false);
    }
  }, [buildPayload, onClose, onSent, prefill?.threadId, sending]);

  const handleDraft = useCallback(async () => {
    if (sending) return;
    const payload = buildPayload();
    setSending(true);
    setError(null);
    try {
      await createDraft(payload);
      onSent('Saved to Drafts');
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Draft save failed');
    } finally {
      setSending(false);
    }
  }, [buildPayload, onClose, onSent, sending]);

  const handleRewrite = useCallback(
    async (style: RewriteStyle) => {
      if (rewriting) return;
      const source = body.trim();
      if (!source) {
        setError('Write something in the body before using Quanty assist.');
        bodyRef.current?.focus();
        return;
      }
      setRewriting(style);
      setError(null);
      try {
        const rewritten = await aiRewrite(source, style);
        setBody(rewritten);
        notify(`Rewritten (${style}).`, 'ok');
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Rewrite failed');
      } finally {
        setRewriting(null);
      }
    },
    [body, notify, rewriting],
  );

  if (!open) return null;

  return (
    <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Compose message">
        <div className="modal-head">
          <h2 className="modal-title">{prefill?.draftId ? 'Edit draft' : prefill?.inReplyTo ? 'Reply' : 'New message'}</h2>
          <span className="badge accent">end-to-end audited</span>
          <button type="button" className="act" onClick={onClose} aria-label="Close composer">
            <X size={16} aria-hidden />
          </button>
        </div>

        <div className="modal-body">
          <div className="compose-to-row">
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="compose-to">To</label>
              <input
                id="compose-to"
                className="input"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                placeholder="name@domain.com, second@domain.com"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <button type="button" className="link-toggle" onClick={() => setShowCcBcc((value) => !value)}>
              {showCcBcc ? 'Hide CC/BCC' : 'CC/BCC'}
            </button>
          </div>

          {showCcBcc ? (
            <div className="form-grid">
              <div className="field">
                <label htmlFor="compose-cc">Cc</label>
                <input
                  id="compose-cc"
                  className="input"
                  value={cc}
                  onChange={(event) => setCc(event.target.value)}
                  placeholder="optional"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label htmlFor="compose-bcc">Bcc</label>
                <input
                  id="compose-bcc"
                  className="input"
                  value={bcc}
                  onChange={(event) => setBcc(event.target.value)}
                  placeholder="optional"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            </div>
          ) : null}

          <input
            className="input compose-subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Subject"
            aria-label="Subject"
            spellCheck={false}
          />

          <div className="compose-toolbar">
            {REWRITE_STYLES.map((option) => (
              <button
                key={option.style}
                type="button"
                className="tool mox"
                onClick={() => void handleRewrite(option.style)}
                disabled={rewriting !== null}
                title={`Quanty rewrite: ${option.label}`}
              >
                {rewriting === option.style ? <span className="spinner" aria-hidden /> : <Wand2 size={12} aria-hidden />}
                {option.label}
              </button>
            ))}
            <span className="act-spacer" />
            <button type="button" className="tool" onClick={() => fileRef.current?.click()}>
              <Paperclip size={12} aria-hidden />
              Attach
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                readFiles(event.target.files);
                event.target.value = '';
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="compose-body">Message</label>
            <textarea
              id="compose-body"
              ref={bodyRef}
              className="textarea"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Write your message. Quanty can formalize, tighten, or expand it."
              style={{ minHeight: 190 }}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void handleSend();
                }
              }}
            />
          </div>

          {attachments.length > 0 ? (
            <div className="attach-list">
              {attachments.map((attachment, index) => (
                <div key={`${attachment.filename}-${index}`} className="attach-pill">
                  <Paperclip size={12} aria-hidden />
                  <span title={attachment.filename}>
                    {attachment.filename} - {Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${attachment.filename}`}
                    onClick={() =>
                      setAttachments((current) => current.filter((_, position) => position !== index))
                    }
                  >
                    <Trash2 size={12} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="form-grid">
            <div className="field">
              <label htmlFor="compose-schedule">
                <CalendarClock size={11} aria-hidden /> Schedule send
              </label>
              <select
                id="compose-schedule"
                className="select"
                value={scheduleMode}
                onChange={(event) => setScheduleMode(event.target.value as ScheduleMode)}
              >
                <option value="now">Send now</option>
                <option value="plus1h">+1 hour</option>
                <option value="tomorrow">Tomorrow 9AM</option>
                <option value="custom">Custom time</option>
              </select>
            </div>
            {scheduleMode === 'custom' ? (
              <div className="field">
                <label htmlFor="compose-custom">Custom date and time</label>
                <input
                  id="compose-custom"
                  type="datetime-local"
                  className="input"
                  value={customSchedule}
                  onChange={(event) => setCustomSchedule(event.target.value)}
                />
              </div>
            ) : (
              <div className="field">
                <label htmlFor="compose-from">From</label>
                <select id="compose-from" className="select" defaultValue={defaultFrom} disabled>
                  {accounts.length === 0 ? <option value={defaultFrom}>{defaultFrom}</option> : null}
                  {accounts.map((account) => (
                    <option key={account.accountId} value={account.email}>
                      {account.email}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {error ? <div className="inline-error">{error}</div> : null}
          <p className="hint">
            Sends are routed through the sovereign engine and audited. Scheduled messages can be cancelled from
            Sent.
          </p>
        </div>

        <div className="modal-foot">
          <button type="button" className="btn primary" onClick={() => void handleSend()} disabled={sending}>
            {sending ? <span className="spinner" aria-hidden /> : <Send size={14} aria-hidden />}
            {scheduleMode === 'now' ? 'Send' : 'Schedule'}
          </button>
          <button type="button" className="btn ghost" onClick={() => void handleDraft()} disabled={sending}>
            Save draft
          </button>
          <span className="act-spacer" />
          <button type="button" className="btn ghost" onClick={onClose} disabled={sending}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
