/**
 * QuantMail Mobile - Theme runtime.
 * Light, dark and high-contrast palettes with the same keys as theme/colors.ts.
 * Preference source of truth: GET/PUT /v1/prefs { theme, highContrast }, mirrored locally.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, useColorScheme } from 'react-native';
import { colors as darkBase } from './colors';
import {
  fetchPrefs,
  readCachedThemePrefs,
  savePrefs,
  ThemePref,
  ThemePrefs,
  writeCachedThemePrefs,
} from '../lib/api-settings';
import { storage } from '../lib/storage';

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

/** Palette shape shared by every scheme. Same keys as `colors`, string-typed values. */
export type ThemeColors = Widen<typeof darkBase>;
export type ColorScheme = 'light' | 'dark';
export type { ThemePref, ThemePrefs };

export const darkColors: ThemeColors = darkBase;

export const lightColors: ThemeColors = {
  background: '#FFFFFF',
  surface: '#F4F4F2',
  surfaceElevated: '#FFFFFF',
  surfaceHover: '#EDEDEB',
  surfaceActive: '#E4E4E1',

  border: '#E3E3E0',
  borderSubtle: '#EEEEEC',
  borderFocus: '#1A8CD8',

  text: '#1F1F1E',
  textSecondary: '#55554F',
  muted: '#8A8A85',
  textDisabled: '#BDBDB8',
  textInverse: '#FFFFFF',

  accent: '#1A8CD8',
  accentHover: '#1679BC',
  accentSubtle: 'rgba(26, 140, 216, 0.12)',

  secondaryAccent: '#E66E00',
  secondaryAccentHover: '#CC6200',
  secondaryAccentSubtle: 'rgba(230, 110, 0, 0.12)',

  success: '#0A8F5F',
  successSubtle: 'rgba(10, 143, 95, 0.12)',
  warning: '#B98900',
  warningSubtle: 'rgba(185, 137, 0, 0.14)',
  danger: '#D92D20',
  dangerSubtle: 'rgba(217, 45, 32, 0.10)',
  info: '#1A8CD8',

  categories: {
    PRIMARY: '#1A8CD8',
    UPDATES: '#6B4A8A',
    SOCIAL: '#D0136B',
    PROMOTIONS: '#0A8F5F',
    FORUMS: '#E66E00',
  },

  security: {
    legitimate: '#0A8F5F',
    suspicious: '#B98900',
    phishing: '#D92D20',
    moxVerified: '#E66E00',
    dkimValid: '#0A8F5F',
    neutral: '#8A8A85',
  },

  overlay: 'rgba(15, 15, 15, 0.40)',
  modalBackground: '#FFFFFF',
};

export const darkHighContrastColors: ThemeColors = {
  ...darkColors,
  surface: '#101214',
  border: '#8B9196',
  borderSubtle: '#5E6469',
  borderFocus: '#4DB5FF',
  text: '#FFFFFF',
  textSecondary: '#E1E4E6',
  muted: '#BFC3C7',
  textDisabled: '#8B9196',
  accent: '#4DB5FF',
  accentHover: '#2FA4F7',
  success: '#2EE6A0',
  warning: '#FFE14D',
  danger: '#FF5C66',
  info: '#4DB5FF',
};

export const lightHighContrastColors: ThemeColors = {
  ...lightColors,
  surface: '#EFEFEC',
  border: '#5C5C57',
  borderSubtle: '#8F8F89',
  borderFocus: '#004F8C',
  text: '#000000',
  textSecondary: '#2B2B28',
  muted: '#45453F',
  textDisabled: '#6E6E68',
  accent: '#005FA8',
  accentHover: '#004F8C',
  success: '#006B45',
  warning: '#7A5A00',
  danger: '#A8140A',
  info: '#005FA8',
};

export function paletteFor(scheme: ColorScheme, highContrast: boolean): ThemeColors {
  if (scheme === 'light') return highContrast ? lightHighContrastColors : lightColors;
  return highContrast ? darkHighContrastColors : darkColors;
}

export interface ThemeContextValue {
  colors: ThemeColors;
  scheme: ColorScheme;
  prefs: ThemePrefs;
  setTheme: (theme: ThemePref) => Promise<void>;
  setHighContrast: (enabled: boolean) => Promise<void>;
}

const DEFAULT_PREFS: ThemePrefs = { theme: 'system', highContrast: false };

const ThemeContext = createContext<ThemeContextValue>({
  colors: darkColors,
  scheme: 'dark',
  prefs: DEFAULT_PREFS,
  setTheme: async () => undefined,
  setHighContrast: async () => undefined,
});

export function ThemeProvider({ children }: { children: React.ReactNode }): React.ReactNode {
  const systemScheme = useColorScheme();
  const [prefs, setPrefs] = useState<ThemePrefs>(DEFAULT_PREFS);
  const prefsRef = useRef<ThemePrefs>(prefs);
  prefsRef.current = prefs;
  const [systemHighContrast, setSystemHighContrast] = useState(false);
  const explicitHighContrast = useRef(false);

  const applyRemote = useCallback(async () => {
    try {
      // Signed out: /v1/prefs would only 401. onAuthChange re-runs this after sign-in.
      if (!(await storage.getAuthToken())) return;
      const remote = await fetchPrefs();
      const next: ThemePrefs = {
        theme: isThemePref(remote.theme) ? remote.theme : 'system',
        highContrast: typeof remote.highContrast === 'boolean' ? remote.highContrast : false,
      };
      explicitHighContrast.current = typeof remote.highContrast === 'boolean';
      setPrefs(next);
      await writeCachedThemePrefs(next);
    } catch {
      // Offline or signed out: keep the locally cached preference.
    }
  }, []);

  useEffect(() => {
    let alive = true;
    readCachedThemePrefs().then((cached) => {
      if (alive && cached) {
        // Only an explicit "on" is known from the cache; "off" may just be the default.
        explicitHighContrast.current = cached.highContrast;
        prefsRef.current = cached;
        setPrefs(cached);
      }
    });
    applyRemote();
    const check = AccessibilityInfo.isHighTextContrastEnabled;
    if (check) {
      check()
        .then((on) => alive && setSystemHighContrast(!!on))
        .catch(() => undefined);
    }
    const unsubscribe = storage.onAuthChange((token) => {
      if (token) applyRemote();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [applyRemote]);

  const persist = useCallback(async (patch: Partial<ThemePrefs>) => {
    const merged: ThemePrefs = { ...prefsRef.current, ...patch };
    prefsRef.current = merged;
    setPrefs(merged);
    await writeCachedThemePrefs(merged);
    try {
      await savePrefs(patch);
    } catch {
      // Local mirror keeps the choice; the next successful PUT syncs it.
    }
  }, []);

  const setTheme = useCallback((theme: ThemePref) => persist({ theme }), [persist]);
  const setHighContrast = useCallback(
    (enabled: boolean) => {
      explicitHighContrast.current = true;
      return persist({ highContrast: enabled });
    },
    [persist]
  );

  const scheme: ColorScheme =
    prefs.theme === 'system' ? (systemScheme === 'light' ? 'light' : 'dark') : prefs.theme;
  const highContrast = explicitHighContrast.current ? prefs.highContrast : prefs.highContrast || systemHighContrast;

  const value = useMemo<ThemeContextValue>(
    () => ({ colors: paletteFor(scheme, highContrast), scheme, prefs, setTheme, setHighContrast }),
    [scheme, highContrast, prefs, setTheme, setHighContrast]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

/**
 * Builds a themed style hook:
 *   const useStyles = makeStyles((c, scheme) => ({ root: { backgroundColor: c.background } }));
 *   const styles = useStyles();
 */
export function makeStyles<T extends Record<string, any>>(
  factory: (c: ThemeColors, scheme: ColorScheme) => T
): () => T {
  return function useThemedStyles(): T {
    const { colors, scheme } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors, scheme)), [colors, scheme]);
  };
}

function isThemePref(value: unknown): value is ThemePref {
  return value === 'system' || value === 'light' || value === 'dark';
}
