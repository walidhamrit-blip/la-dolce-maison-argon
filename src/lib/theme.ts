export type Theme = 'light' | 'dark';
export const THEME_STORAGE_KEY = 'la-dolce-maison-theme';

/** An explicit, valid choice wins over the system preference. */
export function resolveTheme(saved: string | null, prefersDark: boolean): Theme {
  return saved === 'light' || saved === 'dark' ? saved : prefersDark ? 'dark' : 'light';
}

export function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  let saved: string | null = null;
  try { saved = window.localStorage.getItem(THEME_STORAGE_KEY); } catch { /* storage may be unavailable */ }
  return resolveTheme(saved, typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

export function saveTheme(theme: Theme): void {
  try { window.localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* keep the choice for this session */ }
}
