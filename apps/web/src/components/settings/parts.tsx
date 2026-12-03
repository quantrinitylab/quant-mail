'use client';

import type { ReactNode } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';

/* Small building blocks shared by the settings pages (styles: styles/settings.css). */

export function Row({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children?: ReactNode }) {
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

export function Switch({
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

export function Segment<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="qs-segment" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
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

export function Loading({ text }: { text: string }) {
  return (
    <div className="qs-loading" role="status">
      <Loader2 size={16} className="qs-spin" aria-hidden />
      {text}
    </div>
  );
}
