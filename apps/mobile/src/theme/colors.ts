/**
 * QuantMail design system - color tokens (dark base palette).
 * Fluent-style palette: brand blue accent, near-black surfaces in dark mode.
 * Every key here must also exist in the light and high-contrast palettes (theme/ThemeProvider.tsx).
 */

export const colors = {
  // Surfaces
  background: '#000000',
  surface: '#141414',
  surfaceElevated: '#1F1F1F',
  surfaceHover: '#262626',
  surfaceActive: '#2E2E2E',

  // Borders & Dividers
  border: '#333333',
  borderSubtle: '#242424',
  borderFocus: '#479EF5',

  // Typography
  text: '#FFFFFF',
  textSecondary: '#C8C8C8',
  muted: '#9E9E9E',
  textDisabled: '#5C5C5C',
  textInverse: '#000000',

  // Brand Accents (kept as `accent*` for existing consumers)
  accent: '#479EF5',
  accentHover: '#62ABF5',
  accentSubtle: 'rgba(71, 158, 245, 0.16)',

  secondaryAccent: '#FF7A00',
  secondaryAccentHover: '#E66E00',
  secondaryAccentSubtle: 'rgba(255, 122, 0, 0.14)',

  // Brand + chrome
  brand: '#479EF5',
  brandHover: '#62ABF5',
  brandPressed: '#2886DE',
  brandSubtle: 'rgba(71, 158, 245, 0.16)',
  /** Text/icon color drawn on top of a `brand` fill (FAB, primary buttons). */
  onBrand: '#000000',
  /** Mail list header bar. Light: brand blue. Dark: near-black. */
  headerBackground: '#141414',
  headerText: '#FFFFFF',
  headerTextSecondary: '#C8C8C8',
  /** Pressed/selected chip on the header bar. */
  headerChip: 'rgba(255, 255, 255, 0.12)',
  tabBarBackground: '#141414',
  tabBarActive: '#479EF5',
  tabBarInactive: '#9E9E9E',
  /** Selected list row background. */
  selected: 'rgba(71, 158, 245, 0.16)',
  unread: '#479EF5',
  flag: '#E37D80',
  pin: '#479EF5',

  // Semantic Status
  success: '#54B054',
  successSubtle: 'rgba(84, 176, 84, 0.14)',
  warning: '#F2C661',
  warningSubtle: 'rgba(242, 198, 97, 0.14)',
  danger: '#DC626D',
  dangerSubtle: 'rgba(220, 98, 109, 0.14)',
  info: '#479EF5',

  // Swipe action fills
  swipeArchive: '#2F8A3F',
  swipeDelete: '#C4314B',
  swipeFlag: '#C0821E',
  swipeRead: '#2886DE',
  swipeSnooze: '#7160E8',
  swipeMove: '#5C5C5C',

  // Mail Smart Inbox Categories
  categories: {
    PRIMARY: '#479EF5',
    UPDATES: '#A083D8',
    SOCIAL: '#EE5FB7',
    PROMOTIONS: '#54B054',
    FORUMS: '#F7894A',
  },

  // Phishing Risk & Security Badges
  security: {
    legitimate: '#54B054',
    suspicious: '#F2C661',
    phishing: '#DC626D',
    moxVerified: '#FF7A00',
    dkimValid: '#54B054',
    neutral: '#9E9E9E',
  },

  // Overlays
  overlay: 'rgba(0, 0, 0, 0.6)',
  modalBackground: '#1F1F1F',
} as const;

export type ColorTheme = typeof colors;
export type CategoryColorKey = keyof typeof colors.categories;
export type SecurityColorKey = keyof typeof colors.security;
