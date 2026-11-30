'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  FileText,
  Plus,
  Search,
  Send,
  Tag,
  Trash2,
  X,
} from 'lucide-react';

export interface SnippetTemplate {
  id: string;
  name: string;
  subject: string;
  category: string;
  body: string;
  isDefault?: boolean;
  updatedAt: string;
}

export interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertTemplate?: (template: { subject: string; body: string }) => void;
}

const STORAGE_KEY = 'quantmail.templates';

const VARIABLE_TAGS = ['{{name}}', '{{company}}', '{{date}}'] as const;

const CATEGORY_OPTIONS = ['Onboarding', 'Meetings', 'Updates', 'Availability', 'Follow-up', 'Custom'] as const;

const SEED_TEMPLATES: SnippetTemplate[] = [
  {
    id: 'tpl-welcome-onboarding',
    name: 'Welcome & Onboarding',
    subject: 'Welcome to QuantMail',
    category: 'Onboarding',
    body: [
      'Hi {{name}},',
      '',
      'Welcome to QuantMail. Your sovereign inbox is provisioned and ready for end-to-end audited communication.',
      '',
      'Access your workspace here: {{accountUrl}}',
      '',
      'Recommended next steps:',
      '- Verify your primary domain and DKIM keys',
      '- Configure your HTML signature and sovereign aliases',
      '- Connect external IMAP or OAuth mailboxes if needed',
      '',
      'Best regards,',
      'The QuantMail Team',
    ].join('\n'),
    isDefault: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tpl-meeting-request',
    name: 'Meeting Request',
    subject: 'Quick chat regarding {{topic}}',
    category: 'Meetings',
    body: [
      'Hi {{name}},',
      '',
      'I would like to schedule a brief conversation regarding {{topic}} with {{company}}.',
      '',
      'You can pick a slot directly via my scheduling link:',
      'https://cal.quantmail.in/schedule',
      '',
      'If none of those times work, feel free to propose an alternative around {{date}}.',
      '',
      'Best,',
    ].join('\n'),
    isDefault: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tpl-investor-partner-update',
    name: 'Investor / Partner Update',
    subject: '{{company}} Update - {{date}}',
    category: 'Updates',
    body: [
      'Hi {{name}},',
      '',
      'Here is our structured update for {{company}} as of {{date}}.',
      '',
      'Highlights',
      '- Shipped sovereign mailbox milestones on schedule',
      '- Expanded pilot deployments with zero-downtime migration',
      '',
      'Lowlights',
      '- External DNS propagation delays on legacy registrar integrations',
      '',
      'KPIs',
      '- Active Workspaces: [Value]',
      '- Deliverability Score: [Value]',
      '- Monthly Retention: [Value]',
      '',
      'Asks',
      '- Introductions to security-focused engineering leaders',
      '- Feedback on our upcoming Q4 enterprise roadmap',
      '',
      'Thank you for your continued support.',
    ].join('\n'),
    isDefault: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tpl-out-of-office',
    name: 'Out of Office',
    subject: 'Out of Office: Returning {{date}}',
    category: 'Availability',
    body: [
      'Hi {{name}},',
      '',
      'Thank you for your message. I am currently out of the office from [Start Date] until {{date}} with limited access to email.',
      '',
      'I will reply as soon as I am back on {{date}}.',
      '',
      'For urgent matters regarding {{company}}, please reach our emergency contact at security@quantmail.in or +1 (415) 555-0199.',
      '',
      'Best regards,',
    ].join('\n'),
    isDefault: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tpl-quick-follow-up',
    name: 'Quick Follow Up',
    subject: 'Following up - {{company}}',
    category: 'Follow-up',
    body: [
      'Hi {{name}},',
      '',
      'Sending a gentle bump on my previous email so it stays top of mind.',
      '',
      'Let me know if you have any questions or if {{date}} works for a quick sync.',
      '',
      'Best,',
    ].join('\n'),
    isDefault: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function extractVariables(subject: string, body: string): string[] {
  const matches = `${subject}\n${body}`.match(/\{\{[a-zA-Z0-9_]+\}\}/g) ?? [];
  return Array.from(new Set(matches));
}

function normalizeTemplates(raw: unknown): SnippetTemplate[] {
  if (!Array.isArray(raw)) return SEED_TEMPLATES;
  const result: SnippetTemplate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Partial<SnippetTemplate>;
    if (typeof t.name !== 'string' || !t.name.trim()) continue;
    result.push({
      id: typeof t.id === 'string' && t.id ? t.id : `tpl-${Date.now()}-${result.length}`,
      name: t.name.trim(),
      subject: typeof t.subject === 'string' ? t.subject : '',
      category: typeof t.category === 'string' && t.category.trim() ? t.category.trim() : 'Custom',
      body: typeof t.body === 'string' ? t.body : '',
      isDefault: Boolean(t.isDefault),
      updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : new Date().toISOString(),
    });
  }
  return result.length > 0 ? result : SEED_TEMPLATES;
}

export default function TemplatesModal({
  isOpen,
  onClose,
  onInsertTemplate,
}: TemplatesModalProps) {
  const [templates, setTemplates] = useState<SnippetTemplate[]>(SEED_TEMPLATES);
  const [hydrated, setHydrated] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(SEED_TEMPLATES[0]?.id ?? '');
  const [isCreating, setIsCreating] = useState(false);

  const [draftName, setDraftName] = useState('');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftCategory, setDraftCategory] = useState<string>('Custom');
  const [draftBody, setDraftBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [activeField, setActiveField] = useState<'subject' | 'body'>('body');

  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let initial = SEED_TEMPLATES;
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) {
        initial = normalizeTemplates(JSON.parse(stored));
      } else {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_TEMPLATES));
      }
    } catch {
      initial = SEED_TEMPLATES;
    }
    setTemplates(initial);
    const first = initial[0];
    if (first) {
      setSelectedId(first.id);
      setDraftName(first.name);
      setDraftSubject(first.subject);
      setDraftCategory(first.category);
      setDraftBody(first.body);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
    } catch {
      // Ignore quota errors
    }
  }, [templates, hydrated]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  const filteredTemplates = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return templates;
    return templates.filter(
      (tpl) =>
        tpl.name.toLowerCase().includes(needle) ||
        tpl.subject.toLowerCase().includes(needle) ||
        tpl.category.toLowerCase().includes(needle) ||
        tpl.body.toLowerCase().includes(needle),
    );
  }, [search, templates]);

  const activeTemplate = useMemo(
    () => (isCreating ? null : templates.find((tpl) => tpl.id === selectedId) ?? null),
    [isCreating, selectedId, templates],
  );

  const selectTemplate = useCallback((tpl: SnippetTemplate) => {
    setIsCreating(false);
    setSelectedId(tpl.id);
    setDraftName(tpl.name);
    setDraftSubject(tpl.subject);
    setDraftCategory(tpl.category);
    setDraftBody(tpl.body);
    setError(null);
    setSavedNotice(false);
  }, []);

  const startNewTemplate = useCallback(() => {
    setIsCreating(true);
    setDraftName('');
    setDraftSubject('');
    setDraftCategory('Custom');
    setDraftBody('Hi {{name}},\n\n');
    setError(null);
    setSavedNotice(false);
  }, []);

  const insertVariableTag = useCallback(
    (tag: string) => {
      if (activeField === 'subject' && subjectRef.current) {
        const el = subjectRef.current;
        const start = el.selectionStart ?? draftSubject.length;
        const end = el.selectionEnd ?? draftSubject.length;
        const next = `${draftSubject.slice(0, start)}${tag}${draftSubject.slice(end)}`;
        setDraftSubject(next);
        window.setTimeout(() => {
          el.focus();
          el.setSelectionRange(start + tag.length, start + tag.length);
        }, 0);
        return;
      }

      const el = bodyRef.current;
      if (!el) {
        setDraftBody((prev) => `${prev}${tag}`);
        return;
      }
      const start = el.selectionStart ?? draftBody.length;
      const end = el.selectionEnd ?? draftBody.length;
      const next = `${draftBody.slice(0, start)}${tag}${draftBody.slice(end)}`;
      setDraftBody(next);
      window.setTimeout(() => {
        el.focus();
        el.setSelectionRange(start + tag.length, start + tag.length);
      }, 0);
    },
    [activeField, draftBody, draftSubject],
  );

  const handleSave = useCallback(() => {
    const cleanName = draftName.trim();
    if (!cleanName) {
      setError('Template name is required.');
      return;
    }
    if (!draftBody.trim() && !draftSubject.trim()) {
      setError('Subject or body content is required.');
      return;
    }

    const now = new Date().toISOString();
    if (isCreating) {
      const created: SnippetTemplate = {
        id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        subject: draftSubject,
        category: draftCategory.trim() || 'Custom',
        body: draftBody,
        isDefault: false,
        updatedAt: now,
      };
      setTemplates((prev) => [created, ...prev]);
      setIsCreating(false);
      setSelectedId(created.id);
    } else if (activeTemplate) {
      setTemplates((prev) =>
        prev.map((tpl) =>
          tpl.id === activeTemplate.id
            ? {
                ...tpl,
                name: cleanName,
                subject: draftSubject,
                category: draftCategory.trim() || 'Custom',
                body: draftBody,
                updatedAt: now,
              }
            : tpl,
        ),
      );
    }
    setError(null);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  }, [activeTemplate, draftBody, draftCategory, draftName, draftSubject, isCreating]);

  const handleDelete = useCallback(
    (id: string) => {
      setTemplates((prev) => {
        const remaining = prev.filter((tpl) => tpl.id !== id);
        const fallback = remaining[0];
        if (selectedId === id) {
          if (fallback) {
            setSelectedId(fallback.id);
            setDraftName(fallback.name);
            setDraftSubject(fallback.subject);
            setDraftCategory(fallback.category);
            setDraftBody(fallback.body);
          } else {
            setSelectedId('');
            setIsCreating(true);
            setDraftName('');
            setDraftSubject('');
            setDraftCategory('Custom');
            setDraftBody('');
          }
        }
        return remaining;
      });
    },
    [selectedId],
  );

  const handleCopy = useCallback(() => {
    const formatted = draftSubject.trim() ? `Subject: ${draftSubject}\n\n${draftBody}` : draftBody;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(formatted);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 1800);
    }
  }, [draftBody, draftSubject]);

  const handleInsertIntoCompose = useCallback(() => {
    if (onInsertTemplate) {
      onInsertTemplate({ subject: draftSubject, body: draftBody });
      onClose();
    } else {
      handleCopy();
    }
  }, [draftBody, draftSubject, handleCopy, onClose, onInsertTemplate]);

  const detectedVars = useMemo(() => extractVariables(draftSubject, draftBody), [draftBody, draftSubject]);

  const hasUnsavedChanges = useMemo(() => {
    if (isCreating) return Boolean(draftName.trim() || draftSubject.trim() || draftBody.trim());
    if (!activeTemplate) return false;
    return (
      activeTemplate.name !== draftName ||
      activeTemplate.subject !== draftSubject ||
      activeTemplate.category !== draftCategory ||
      activeTemplate.body !== draftBody
    );
  }, [activeTemplate, draftBody, draftCategory, draftName, draftSubject, isCreating]);

  if (!isOpen) return null;

  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      style={{ background: 'rgba(0, 0, 0, 0.78)' }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Templates & Snippets"
        style={{
          maxWidth: 960,
          height: '82vh',
          maxHeight: 740,
          background: '#000000',
          border: '1px solid #2F3336',
          color: '#EFF3F4',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          className="modal-head"
          style={{
            borderBottom: '1px solid #2F3336',
            background: '#000000',
            gap: 10,
            padding: '14px 16px',
          }}
        >
          <FileText size={17} color="#1D9BF0" aria-hidden />
          <h2 className="modal-title" style={{ color: '#EFF3F4', margin: 0 }}>
            Templates &amp; Snippets
          </h2>
          <span className="badge neutral mono">{templates.length}</span>

          <button type="button" className="btn primary sm" onClick={startNewTemplate}>
            <Plus size={14} aria-hidden />
            Create Template
          </button>

          <button type="button" className="act" onClick={onClose} aria-label="Close templates">
            <X size={16} aria-hidden />
          </button>
        </div>

        {/* Two-column body */}
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          {/* Left list */}
          <div
            style={{
              width: 310,
              minWidth: 240,
              borderRight: '1px solid #2F3336',
              background: '#000000',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ padding: '10px 12px', borderBottom: '1px solid #2F3336' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  height: 32,
                  padding: '0 10px',
                  borderRadius: 999,
                  background: '#16181C',
                  border: '1px solid #2F3336',
                }}
              >
                <Search size={13} color="#71767B" aria-hidden />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter templates..."
                  aria-label="Filter templates"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'transparent',
                    border: 0,
                    outline: 'none',
                    fontSize: 12.5,
                    color: '#EFF3F4',
                  }}
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear template search"
                    style={{ color: '#71767B', display: 'grid', placeItems: 'center' }}
                  >
                    <X size={12} aria-hidden />
                  </button>
                ) : null}
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto' }}>
              {filteredTemplates.length === 0 ? (
                <div style={{ padding: '40px 16px', textAlign: 'center', color: '#71767B', fontSize: 12.5 }}>
                  No templates match your search.
                </div>
              ) : (
                filteredTemplates.map((tpl) => {
                  const isSelected = !isCreating && selectedId === tpl.id;
                  const vars = extractVariables(tpl.subject, tpl.body);
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => selectTemplate(tpl)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '12px 14px',
                        borderBottom: '1px solid #2F3336',
                        background: isSelected ? '#16181C' : 'transparent',
                        borderLeft: isSelected ? '2px solid #1D9BF0' : '2px solid transparent',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        transition: 'background 120ms ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: '#EFF3F4',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {tpl.name}
                        </span>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: 999,
                            background: '#000000',
                            border: '1px solid #2F3336',
                            color: '#1D9BF0',
                            flex: 'none',
                          }}
                        >
                          {tpl.category}
                        </span>
                      </div>

                      <div
                        style={{
                          fontSize: 11.5,
                          color: '#71767B',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {tpl.subject || '(no subject)'}
                      </div>

                      {vars.length > 0 ? (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
                          {vars.slice(0, 3).map((token) => (
                            <span
                              key={token}
                              className="mono"
                              style={{
                                fontSize: 10,
                                padding: '0 5px',
                                borderRadius: 4,
                                background: 'rgba(29, 155, 240, 0.1)',
                                color: '#1D9BF0',
                              }}
                            >
                              {token}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right template editor */}
          <div
            style={{
              flex: 1,
              minWidth: 0,
              overflowY: 'auto',
              padding: 22,
              background: '#000000',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Edit3 size={15} color="#1D9BF0" aria-hidden />
                <span style={{ fontSize: 14, fontWeight: 800, color: '#EFF3F4' }}>
                  {isCreating ? 'New Template' : 'Template Editor'}
                </span>
                {hasUnsavedChanges ? (
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: 'rgba(29, 155, 240, 0.14)',
                      color: '#1D9BF0',
                    }}
                  >
                    Unsaved
                  </span>
                ) : null}
              </div>

              {!isCreating && activeTemplate ? (
                <button
                  type="button"
                  className="btn ghost sm danger"
                  onClick={() => handleDelete(activeTemplate.id)}
                  aria-label={`Delete ${activeTemplate.name}`}
                >
                  <Trash2 size={12} aria-hidden />
                  Delete
                </button>
              ) : null}
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="tpl-name">Template Name</label>
                <input
                  id="tpl-name"
                  className="input"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Quarterly Partner Update"
                  style={{ background: '#16181C', borderColor: '#2F3336', color: '#EFF3F4' }}
                />
              </div>

              <div className="field">
                <label htmlFor="tpl-category">Category</label>
                <select
                  id="tpl-category"
                  className="select"
                  value={CATEGORY_OPTIONS.includes(draftCategory as (typeof CATEGORY_OPTIONS)[number]) ? draftCategory : 'Custom'}
                  onChange={(e) => setDraftCategory(e.target.value)}
                  style={{ background: '#16181C', borderColor: '#2F3336', color: '#EFF3F4' }}
                >
                  {CATEGORY_OPTIONS.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="tpl-subject">Subject</label>
              <input
                id="tpl-subject"
                ref={subjectRef}
                className="input"
                value={draftSubject}
                onFocus={() => setActiveField('subject')}
                onChange={(e) => setDraftSubject(e.target.value)}
                placeholder="Subject line with optional {{variable}}"
                style={{ background: '#16181C', borderColor: '#2F3336', color: '#EFF3F4' }}
              />
            </div>

            {/* Variable tags toolbar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                padding: '8px 10px',
                borderRadius: 8,
                background: '#16181C',
                border: '1px solid #2F3336',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#71767B',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                <Tag size={12} color="#1D9BF0" aria-hidden />
                Variables
              </span>
              {VARIABLE_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => insertVariableTag(tag)}
                  className="mono"
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    padding: '3px 9px',
                    borderRadius: 999,
                    background: '#000000',
                    border: '1px solid #2F3336',
                    color: '#1D9BF0',
                  }}
                >
                  + {tag}
                </button>
              ))}
              {detectedVars.length > 0 ? (
                <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, color: '#71767B' }}>
                  Active: {detectedVars.join(', ')}
                </span>
              ) : null}
            </div>

            <div className="field" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <label htmlFor="tpl-body">Body</label>
              <textarea
                id="tpl-body"
                ref={bodyRef}
                className="textarea"
                value={draftBody}
                onFocus={() => setActiveField('body')}
                onChange={(e) => setDraftBody(e.target.value)}
                placeholder="Write your template body. Click any variable tag above to insert it."
                style={{
                  flex: 1,
                  minHeight: 210,
                  background: '#16181C',
                  borderColor: '#2F3336',
                  color: '#EFF3F4',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            {error ? <div className="inline-error">{error}</div> : null}

            {/* Action footer */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                paddingTop: 10,
                borderTop: '1px solid #2F3336',
                flexWrap: 'wrap',
              }}
            >
              <button type="button" className="btn primary" onClick={handleInsertIntoCompose}>
                <Send size={13} aria-hidden />
                Insert into Compose
              </button>

              <button type="button" className="btn ghost" onClick={handleCopy}>
                {copiedNotice ? <Check size={13} color="#00BA7C" aria-hidden /> : <Copy size={13} aria-hidden />}
                {copiedNotice ? 'Copied' : 'Copy'}
              </button>

              <span className="act-spacer" />

              <button type="button" className="btn ghost" onClick={handleSave}>
                {savedNotice ? <Check size={13} color="#00BA7C" aria-hidden /> : null}
                {savedNotice ? 'Saved' : isCreating ? 'Save New Template' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
