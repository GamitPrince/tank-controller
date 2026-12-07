import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { palettes, vessel, type ThemeName } from './colors';

interface ThemeContextValue {
  theme: ThemeName;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Publishes the palette as CSS custom properties on the root element, so a
 * stylesheet and an inline style read the same tokens and only one of them
 * has to change when a token does.
 */
function applyTheme(theme: ThemeName): void {
  const root = document.documentElement;
  const palette = palettes[theme];

  root.dataset.theme = theme;
  root.style.setProperty('--color-page', palette.page);
  root.style.setProperty('--color-panel', palette.panel);
  root.style.setProperty('--color-ink', palette.ink);
  root.style.setProperty('--color-value', palette.value);
  root.style.setProperty('--color-edge', palette.edge);
  root.style.setProperty('--color-rail', palette.rail);
  root.style.setProperty('--color-muted', palette.muted);
  root.style.setProperty('--color-accent', palette.accent);
  root.style.setProperty('--color-accent-wash', palette.accentWash);
  root.style.setProperty('--color-vessel-empty', vessel[theme].empty);
  root.style.setProperty('--color-vessel-material', vessel[theme].material);
  root.style.setProperty('--color-vessel-mark', vessel[theme].mark);
}

/** The reference design is light, so day is the theme the app opens in. */
export const DEFAULT_THEME: ThemeName = 'day';

export function ThemeProvider({
  children,
  initialTheme = DEFAULT_THEME,
}: {
  children: React.ReactNode;
  initialTheme?: ThemeName;
}): JSX.Element {
  const [theme, setTheme] = useState<ThemeName>(initialTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === 'night' ? 'day' : 'night'));
  }, []);

  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside a ThemeProvider');
  return value;
}
