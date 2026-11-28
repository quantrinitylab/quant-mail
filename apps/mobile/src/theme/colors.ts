/**
 * QuantMail Sovereign Obsidian Design System - Color Tokens
 * Cross-platform theme palette adhering to zero-emoji, high-contrast, pure dark mode guidelines.
 */

export const colors = {
  // Core Obsidian Surfaces
  background: '#000000',
  surface: '#16181C',
  surfaceElevated: '#1E2124',
  surfaceHover: '#22262B',
  surfaceActive: '#2C3036',

  // Borders & Dividers
  border: '#2F3336',
  borderSubtle: '#202327',
  borderFocus: '#1D9BF0',

  // Typography
  text: '#EFF3F4',
  textSecondary: '#A4A8AD',
  muted: '#71767B',
  textDisabled: '#4B5158',
  textInverse: '#000000',

  // Brand Accents
  accent: '#1D9BF0', // QuantMail Blue
  accentHover: '#1A8CD8',
  accentSubtle: 'rgba(29, 155, 240, 0.12)',

  secondaryAccent: '#FF7A00', // QuantMail Orange / Mox
  secondaryAccentHover: '#E66E00',
  secondaryAccentSubtle: 'rgba(255, 122, 0, 0.12)',

  // Semantic Status
  success: '#00BA7C',
  successSubtle: 'rgba(0, 186, 124, 0.12)',
  warning: '#FFD400',
  warningSubtle: 'rgba(255, 212, 0, 0.12)',
  danger: '#F4212E',
  dangerSubtle: 'rgba(244, 33, 46, 0.12)',
  info: '#1D9BF0',

  // Mail Smart Inbox Categories
  categories: {
    PRIMARY: '#1D9BF0',
    UPDATES: '#795298',
    SOCIAL: '#F91880',
    PROMOTIONS: '#00BA7C',
    FORUMS: '#FF7A00',
  },

  // Phishing Risk & Security Badges
  security: {
    legitimate: '#00BA7C',
    suspicious: '#FFD400',
    phishing: '#F4212E',
    moxVerified: '#FF7A00',
    dkimValid: '#00BA7C',
    neutral: '#71767B',
  },

  // Overlays
  overlay: 'rgba(0, 0, 0, 0.75)',
  modalBackground: '#16181C',
} as const;

export type ColorTheme = typeof colors;
export type CategoryColorKey = keyof typeof colors.categories;
export type SecurityColorKey = keyof typeof colors.security;
