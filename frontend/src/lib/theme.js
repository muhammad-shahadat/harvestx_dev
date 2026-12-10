export const THEME_KEY = 'harvestx.theme';
export const THEMES = ['light', 'dark', 'system'];

export function readTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (THEMES.includes(saved)) return saved;
  } catch {
    // storage unavailable: use the default
  }
  return 'system';
}

export function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}

const query = () => window.matchMedia('(prefers-color-scheme: dark)');

export function isDark(theme) {
  return theme === 'dark' || (theme === 'system' && query().matches);
}

/** Sets or removes the `dark` class on <html>. */
export function applyTheme(theme) {
  document.documentElement.classList.toggle('dark', isDark(theme));
}
