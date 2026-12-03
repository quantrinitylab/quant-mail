'use client';

/** Left pane: mini month calendar + "My calendars" list with color/rename/delete/share menu. */
import { useCallback, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, MoreHorizontal, CalendarPlus, Check } from 'lucide-react';
import { CALENDAR_COLORS, type Calendar, type CalendarColor, type CalendarPrefs } from '@/lib/api-calendar';
import { addDays, addMonths, colorVar, dayKey, fmtDate, sameDay, startOfMonth, startOfWeek, weekdayNarrow } from './cal-utils';
import { Menu, Modal } from './cal-ui';

interface MiniMonthProps {
  prefs: CalendarPrefs;
  selected: Date;
  highlight: Date[];
  busyDays?: Set<string>;
  onPick: (d: Date) => void;
}

export function MiniMonth({ prefs, selected, highlight, busyDays, onPick }: MiniMonthProps) {
  const [month, setMonth] = useState(() => startOfMonth(selected));
  const [lastSelected, setLastSelected] = useState(selected);
  if (!sameDay(lastSelected, selected)) {
    setLastSelected(selected);
    if (selected.getMonth() !== month.getMonth() || selected.getFullYear() !== month.getFullYear()) {
      setMonth(startOfMonth(selected));
    }
  }
  const today = new Date();
  const first = startOfWeek(month, prefs.weekStart);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const hl = useMemo(() => new Set(highlight.map(dayKey)), [highlight]);
  return (
    <div className="qm-cal-mini" aria-label="Date picker">
      <div className="qm-cal-mini-head">
        <span className="qm-cal-mini-title">{fmtDate(month, { month: 'long', year: 'numeric' })}</span>
        <button type="button" className="qm-cal-icon-btn sm" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
          <ChevronUp size={16} />
        </button>
        <button type="button" className="qm-cal-icon-btn sm" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
          <ChevronDown size={16} />
        </button>
      </div>
      <div className="qm-cal-mini-grid" role="grid">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={`h${i}`} className="qm-cal-mini-dow" aria-hidden>
            {weekdayNarrow((prefs.weekStart + i) % 7)}
          </span>
        ))}
        {days.map((d) => {
          const k = dayKey(d);
          const cls = [
            'qm-cal-mini-day',
            d.getMonth() !== month.getMonth() ? 'out' : '',
            hl.has(k) ? 'range' : '',
            sameDay(d, today) ? 'today' : '',
            sameDay(d, selected) ? 'sel' : '',
            busyDays?.has(k) ? 'busy' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={k}
              type="button"
              className={cls}
              aria-label={fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
              aria-current={sameDay(d, today) ? 'date' : undefined}
              onClick={() => onPick(d)}
            >
              <span>{d.getDate()}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface CalendarListProps {
  calendars: Calendar[];
  onToggle: (cal: Calendar) => void;
  onAdd: (name: string, color: CalendarColor) => Promise<void>;
  onRename: (cal: Calendar, name: string) => Promise<void>;
  onColor: (cal: Calendar, color: CalendarColor) => void;
  onDelete: (cal: Calendar) => void;
  onShare: (cal: Calendar) => void;
}

const COLOR_LABEL: Record<CalendarColor, string> = {
  blue: 'Blue',
  green: 'Green',
  orange: 'Orange',
  red: 'Red',
  purple: 'Purple',
  teal: 'Teal',
  pink: 'Pink',
  yellow: 'Yellow',
  gray: 'Gray',
};

export function ColorSwatches({ value, onPick }: { value: CalendarColor; onPick: (c: CalendarColor) => void }) {
  return (
    <div className="qm-cal-swatches" role="radiogroup" aria-label="Color">
      {CALENDAR_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={COLOR_LABEL[c]}
          title={COLOR_LABEL[c]}
          className={`qm-cal-swatch ${value === c ? 'on' : ''}`}
          style={{ background: colorVar(c) }}
          onClick={() => onPick(c)}
        >
          {value === c ? <Check size={12} /> : null}
        </button>
      ))}
    </div>
  );
}

function CalendarRow({
  cal,
  onToggle,
  onMenu,
}: {
  cal: Calendar;
  onToggle: () => void;
  onMenu: (anchor: HTMLButtonElement) => void;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <li className="qm-cal-list-row">
      <label className="qm-cal-check" style={{ ['--qm-cal-c' as string]: colorVar(cal.color) }}>
        <input type="checkbox" checked={cal.visible} onChange={onToggle} />
        <span className="qm-cal-check-box" aria-hidden>
          {cal.visible ? <Check size={12} /> : null}
        </span>
        <span className="qm-cal-check-name">{cal.name}</span>
      </label>
      <button
        ref={btn}
        type="button"
        className="qm-cal-icon-btn sm qm-cal-row-more"
        aria-label={`Options for ${cal.name}`}
        aria-haspopup="menu"
        onClick={() => btn.current && onMenu(btn.current)}
      >
        <MoreHorizontal size={16} />
      </button>
    </li>
  );
}

export function CalendarList({ calendars, onToggle, onAdd, onRename, onColor, onDelete, onShare }: CalendarListProps) {
  const [expanded, setExpanded] = useState(true);
  const [menuFor, setMenuFor] = useState<Calendar | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<{ mode: 'add' } | { mode: 'rename'; cal: Calendar } | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState<CalendarColor>('green');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const closeMenu = useCallback(() => setMenuFor(null), []);
  const openAdd = () => {
    setName('');
    setColor(CALENDAR_COLORS[(calendars.length + 1) % CALENDAR_COLORS.length] ?? 'green');
    setErr(null);
    setDialog({ mode: 'add' });
  };
  const submit = async () => {
    const n = name.trim();
    if (!n) {
      setErr('Enter a name.');
      return;
    }
    if (n.length > 120) {
      setErr('Use 120 characters or fewer.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      if (dialog?.mode === 'add') await onAdd(n, color);
      else if (dialog?.mode === 'rename') await onRename(dialog.cal, n);
      setDialog(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };
  const allOn = calendars.length > 0 && calendars.every((c) => c.visible);

  return (
    <div className="qm-cal-lists">
      <button type="button" className="qm-cal-add-cal" onClick={openAdd}>
        <CalendarPlus size={18} />
        <span>Add calendar</span>
      </button>
      <div className="qm-cal-group">
        <div className="qm-cal-group-head">
          <button
            type="button"
            className="qm-cal-icon-btn sm"
            aria-label={expanded ? 'Collapse My calendars' : 'Expand My calendars'}
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
          <label className="qm-cal-check group" style={{ ['--qm-cal-c' as string]: 'var(--brand)' }}>
            <input
              type="checkbox"
              checked={allOn}
              onChange={() => {
                for (const c of calendars) if (c.visible === allOn) onToggle(c);
              }}
            />
            <span className="qm-cal-check-box" aria-hidden>
              {allOn ? <Check size={12} /> : null}
            </span>
            <span className="qm-cal-check-name">My calendars</span>
          </label>
        </div>
        {expanded ? (
          <ul className="qm-cal-list">
            {calendars.map((cal) => (
              <CalendarRow
                key={cal.id}
                cal={cal}
                onToggle={() => onToggle(cal)}
                onMenu={(el) => {
                  anchorRef.current = el;
                  setMenuFor(cal);
                }}
              />
            ))}
          </ul>
        ) : null}
      </div>

      <Menu anchorRef={anchorRef} open={Boolean(menuFor)} onClose={closeMenu}>
        {menuFor ? (
          <>
            <div className="qm-cal-menu-label">Color</div>
            <div className="qm-cal-menu-pad">
              <ColorSwatches
                value={menuFor.color}
                onPick={(c) => {
                  onColor(menuFor, c);
                  closeMenu();
                }}
              />
            </div>
            <div className="qm-cal-menu-sep" />
            <button
              type="button"
              role="menuitem"
              className="qm-cal-menu-item"
              onClick={() => {
                setName(menuFor.name);
                setErr(null);
                setDialog({ mode: 'rename', cal: menuFor });
                closeMenu();
              }}
            >
              Rename
            </button>
            <button
              type="button"
              role="menuitem"
              className="qm-cal-menu-item"
              onClick={() => {
                onShare(menuFor);
                closeMenu();
              }}
            >
              Sharing and permissions
            </button>
            <button
              type="button"
              role="menuitem"
              className="qm-cal-menu-item danger"
              disabled={menuFor.isDefault}
              title={menuFor.isDefault ? 'The default calendar can\u2019t be deleted' : undefined}
              onClick={() => {
                onDelete(menuFor);
                closeMenu();
              }}
            >
              Delete calendar
            </button>
          </>
        ) : null}
      </Menu>

      {dialog ? (
        <Modal
          title={dialog.mode === 'add' ? 'Add calendar' : 'Rename calendar'}
          onClose={() => setDialog(null)}
          className="sm"
          footer={
            <>
              <button type="button" className="qm-cal-btn" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button type="button" className="qm-cal-btn primary" disabled={busy} onClick={() => void submit()}>
                {dialog.mode === 'add' ? 'Save' : 'Rename'}
              </button>
            </>
          }
        >
          <form
            className="qm-cal-form"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label className="qm-cal-field">
              <span>Calendar name</span>
              <input data-autofocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
            </label>
            {dialog.mode === 'add' ? (
              <div className="qm-cal-field">
                <span>Color</span>
                <ColorSwatches value={color} onPick={setColor} />
              </div>
            ) : null}
            {err ? (
              <p className="qm-cal-form-error" role="alert">
                {err}
              </p>
            ) : null}
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
