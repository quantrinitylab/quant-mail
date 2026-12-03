'use client';

import {
  Archive,
  ChevronDown,
  Clock3,
  Filter,
  Flag,
  FolderInput,
  MailOpen,
  PanelLeft,
  Pin,
  Rows3,
  ShieldAlert,
  Tag,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { MailCategory } from '@/lib/api';
import type { MailDensity, MoveFolder, ReadingPanePosition } from '@/lib/api-mail';
import type { ListFilters } from '../MailList';
import { ComposeIcon } from './icons';

type MenuId = 'new' | 'move' | 'snooze' | 'categorize' | 'filter' | null;

export interface MailRibbonProps {
  hasThread: boolean;
  unread: boolean;
  flagged: boolean;
  pinned: boolean;
  onNewMail: () => void;
  onNewEvent: () => void;
  onNewContact: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onReport: () => void;
  onMove: (folder: MoveFolder) => void;
  onToggleFlag: () => void;
  onToggleRead: () => void;
  onTogglePin: () => void;
  onSnooze: (minutes: number) => void;
  categories: Array<{ value: MailCategory; label: string }>;
  onCategorize: (category: MailCategory) => void;
  filters: ListFilters;
  onFiltersChange: (next: ListFilters) => void;
  density: MailDensity;
  onDensityChange: (next: MailDensity) => void;
  readingPane: ReadingPanePosition;
  onReadingPaneChange: (next: ReadingPanePosition) => void;
  navHidden: boolean;
  onToggleNav: () => void;
}

const MOVE_TARGETS: Array<{ value: MoveFolder; label: string }> = [
  { value: 'INBOX', label: 'Inbox' },
  { value: 'ARCHIVE', label: 'Archive' },
  { value: 'SPAM', label: 'Junk' },
  { value: 'TRASH', label: 'Deleted items' },
];

const SNOOZE_OPTIONS: Array<{ minutes: number; label: string }> = [
  { minutes: 60, label: 'In 1 hour' },
  { minutes: 240, label: 'In 4 hours' },
  { minutes: -1, label: 'Tomorrow, 9:00' },
  { minutes: 60 * 24 * 7, label: 'Next week' },
];

const FILTER_OPTIONS: Array<{ key: 'unread' | 'flagged' | 'pinned' | 'hasAttachment' | 'mentions'; label: string }> = [
  { key: 'unread', label: 'Unread' },
  { key: 'flagged', label: 'Flagged' },
  { key: 'pinned', label: 'Pinned' },
  { key: 'hasAttachment', label: 'Has attachments' },
  { key: 'mentions', label: 'Mentions me' },
];

const DENSITIES: Array<{ value: MailDensity; label: string }> = [
  { value: 'roomy', label: 'Roomy' },
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'cozy', label: 'Cozy' },
  { value: 'compact', label: 'Compact' },
];

const PANES: Array<{ value: ReadingPanePosition; label: string }> = [
  { value: 'right', label: 'Show on the right' },
  { value: 'bottom', label: 'Show on the bottom' },
  { value: 'off', label: 'Hidden' },
];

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

function RibbonButton({
  icon,
  label,
  onClick,
  disabled,
  pressed,
  menu,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  menu?: boolean;
}) {
  return (
    <button
      type="button"
      className={`qm-rb-btn${pressed ? ' active' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed === undefined ? undefined : pressed}
      aria-haspopup={menu ? 'menu' : undefined}
      title={label}
    >
      {icon}
      <span className="qm-rb-label">{label}</span>
      {menu ? <ChevronDown size={12} aria-hidden className="qm-rb-caret" /> : null}
    </button>
  );
}

export default function MailRibbon(props: MailRibbonProps) {
  const [tab, setTab] = useState<'home' | 'view'>('home');
  const [menu, setMenu] = useState<MenuId>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setMenu(null), []);
  useDismiss(menu !== null, rootRef, close);

  const toggleMenu = (id: Exclude<MenuId, null>) => setMenu((current) => (current === id ? null : id));
  const run = (fn: () => void) => () => {
    setMenu(null);
    fn();
  };
  const off = !props.hasThread;
  const activeFilters = FILTER_OPTIONS.filter((option) => Boolean(props.filters[option.key])).length;

  return (
    <div className="qm-ribbon" ref={rootRef}>
      <div className="qm-rb-tabs" role="tablist" aria-label="Ribbon">
        <button type="button" role="tab" aria-selected={tab === 'home'} className="qm-rb-tab" onClick={() => setTab('home')}>
          Home
        </button>
        <button type="button" role="tab" aria-selected={tab === 'view'} className="qm-rb-tab" onClick={() => setTab('view')}>
          View
        </button>
      </div>

      {tab === 'home' ? (
        <div className="qm-rb-bar" role="toolbar" aria-label="Mail actions">
          <div className="qm-rb-split">
            <button type="button" className="qm-rb-new" onClick={run(props.onNewMail)}>
              <ComposeIcon size={16} />
              <span>New mail</span>
            </button>
            <button
              type="button"
              className="qm-rb-new-caret"
              aria-label="More new items"
              aria-haspopup="menu"
              aria-expanded={menu === 'new'}
              onClick={() => toggleMenu('new')}
            >
              <ChevronDown size={14} aria-hidden />
            </button>
            {menu === 'new' ? (
              <div className="qm-rb-menu" role="menu">
                <button type="button" role="menuitem" className="qm-rb-item" onClick={run(props.onNewMail)}>
                  Mail
                </button>
                <button type="button" role="menuitem" className="qm-rb-item" onClick={run(props.onNewEvent)}>
                  Event
                </button>
                <button type="button" role="menuitem" className="qm-rb-item" onClick={run(props.onNewContact)}>
                  Contact
                </button>
              </div>
            ) : null}
          </div>

          <span className="qm-rb-sep" aria-hidden />
          <RibbonButton icon={<Trash2 size={16} aria-hidden />} label="Delete" onClick={run(props.onDelete)} disabled={off} />
          <RibbonButton icon={<Archive size={16} aria-hidden />} label="Archive" onClick={run(props.onArchive)} disabled={off} />
          <RibbonButton icon={<ShieldAlert size={16} aria-hidden />} label="Report" onClick={run(props.onReport)} disabled={off} />
          <div className="qm-rb-group">
            <RibbonButton
              icon={<FolderInput size={16} aria-hidden />}
              label="Move"
              onClick={() => toggleMenu('move')}
              disabled={off}
              menu
            />
            {menu === 'move' ? (
              <div className="qm-rb-menu" role="menu">
                {MOVE_TARGETS.map((target) => (
                  <button
                    key={target.value}
                    type="button"
                    role="menuitem"
                    className="qm-rb-item"
                    onClick={run(() => props.onMove(target.value))}
                  >
                    {target.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <span className="qm-rb-sep" aria-hidden />
          <RibbonButton
            icon={<Flag size={16} aria-hidden />}
            label={props.flagged ? 'Unflag' : 'Flag'}
            onClick={run(props.onToggleFlag)}
            disabled={off}
            pressed={props.hasThread ? props.flagged : undefined}
          />
          <RibbonButton
            icon={<MailOpen size={16} aria-hidden />}
            label={props.unread ? 'Mark read' : 'Mark unread'}
            onClick={run(props.onToggleRead)}
            disabled={off}
          />
          <RibbonButton
            icon={<Pin size={16} aria-hidden />}
            label={props.pinned ? 'Unpin' : 'Pin'}
            onClick={run(props.onTogglePin)}
            disabled={off}
            pressed={props.hasThread ? props.pinned : undefined}
          />
          <div className="qm-rb-group">
            <RibbonButton icon={<Clock3 size={16} aria-hidden />} label="Snooze" onClick={() => toggleMenu('snooze')} disabled={off} menu />
            {menu === 'snooze' ? (
              <div className="qm-rb-menu" role="menu">
                {SNOOZE_OPTIONS.map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    role="menuitem"
                    className="qm-rb-item"
                    onClick={run(() => props.onSnooze(option.minutes))}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div className="qm-rb-group">
            <RibbonButton icon={<Tag size={16} aria-hidden />} label="Categorize" onClick={() => toggleMenu('categorize')} disabled={off} menu />
            {menu === 'categorize' ? (
              <div className="qm-rb-menu" role="menu">
                {props.categories.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitem"
                    className="qm-rb-item"
                    onClick={run(() => props.onCategorize(option.value))}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <span className="qm-rb-spacer" />
          <div className="qm-rb-group">
            <RibbonButton
              icon={<Filter size={16} aria-hidden />}
              label={activeFilters > 0 ? `Filter (${activeFilters})` : 'Filter'}
              onClick={() => toggleMenu('filter')}
              pressed={activeFilters > 0}
              menu
            />
            {menu === 'filter' ? (
              <div className="qm-rb-menu end" role="menu" aria-label="Filter messages">
                {FILTER_OPTIONS.map((option) => {
                  const on = Boolean(props.filters[option.key]);
                  return (
                    <button
                      key={option.key}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={on}
                      className={`qm-rb-item${on ? ' checked' : ''}`}
                      onClick={() => props.onFiltersChange({ ...props.filters, [option.key]: !on })}
                    >
                      <span className="qm-rb-check" aria-hidden>
                        {on ? '✓' : ''}
                      </span>
                      {option.label}
                    </button>
                  );
                })}
                {activeFilters > 0 ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="qm-rb-item"
                    onClick={run(() =>
                      props.onFiltersChange({
                        ...props.filters,
                        unread: false,
                        flagged: false,
                        pinned: false,
                        hasAttachment: false,
                        mentions: false,
                      }),
                    )}
                  >
                    <span className="qm-rb-check" aria-hidden />
                    Clear filters
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="qm-rb-bar" role="toolbar" aria-label="View options">
          <RibbonButton
            icon={<PanelLeft size={16} aria-hidden />}
            label={props.navHidden ? 'Show folder pane' : 'Hide folder pane'}
            onClick={props.onToggleNav}
          />
          <span className="qm-rb-sep" aria-hidden />
          <span className="qm-rb-caption">Density</span>
          {DENSITIES.map((option) => (
            <RibbonButton
              key={option.value}
              icon={<Rows3 size={16} aria-hidden />}
              label={option.label}
              onClick={() => props.onDensityChange(option.value)}
              pressed={props.density === option.value}
            />
          ))}
          <span className="qm-rb-sep" aria-hidden />
          <span className="qm-rb-caption">Reading pane</span>
          {PANES.map((option) => (
            <RibbonButton
              key={option.value}
              icon={<PanelLeft size={16} aria-hidden style={{ transform: option.value === 'bottom' ? 'rotate(-90deg)' : 'scaleX(-1)' }} />}
              label={option.label}
              onClick={() => props.onReadingPaneChange(option.value)}
              pressed={props.readingPane === option.value}
            />
          ))}
        </div>
      )}
    </div>
  );
}
