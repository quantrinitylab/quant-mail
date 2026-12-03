import type { SuiteModule } from '@/lib/app-shell';

export const MODULE_LABEL: Record<SuiteModule, string> = {
  mail: 'Mail',
  calendar: 'Calendar',
  people: 'People',
  files: 'Files',
};

export function ModuleIcon({ module, size = 20 }: { module: SuiteModule; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    'aria-hidden': true,
    focusable: false,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (module) {
    case 'mail':
      return (
        <svg {...common}>
          <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
          <path d="m3.5 6 6.5 5 6.5-5" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="2.5" y="3.75" width="15" height="13" rx="2" />
          <path d="M2.5 8h15M6.5 2.5v2.5M13.5 2.5v2.5" />
          <path d="M6 11h1.5M9.25 11h1.5M12.5 11H14M6 13.75h1.5M9.25 13.75h1.5" />
        </svg>
      );
    case 'people':
      return (
        <svg {...common}>
          <circle cx="8" cy="7" r="3" />
          <path d="M2.75 16.25a5.25 5.25 0 0 1 10.5 0" />
          <path d="M13.5 4.25a2.75 2.75 0 0 1 0 5.5M15.25 12.25a4.5 4.5 0 0 1 2 4" />
        </svg>
      );
    case 'files':
      return (
        <svg {...common}>
          <path d="M2.5 5.5a2 2 0 0 1 2-2h3.25l2 2h5.75a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2Z" />
        </svg>
      );
    default:
      return null;
  }
}

export function ComposeIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden
      focusable={false}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M13.5 3.5 16.5 6.5 8 15H5v-3Z" />
      <path d="M3 17.5h14" />
    </svg>
  );
}
