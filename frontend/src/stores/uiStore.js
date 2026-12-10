import { create } from 'zustand';
import i18n from '@/i18n';
import { applyTheme, readTheme, saveTheme } from '@/lib/theme';

export const useUiStore = create((set) => ({
  theme: readTheme(),
  setTheme: (theme) => {
    saveTheme(theme);
    applyTheme(theme);
    set({ theme });
  },

  // 'bn' or 'en'. i18n saves it in localStorage. Sending it to the server when logged in is done by LanguageSwitch.
  language: i18n.language,
  setLanguage: (language) => {
    i18n.changeLanguage(language);
    set({ language });
  },

  sidebarOpen: true,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
}));

// Keep the store right when the language changes elsewhere (i18n directly).
i18n.on('languageChanged', (language) => {
  if (useUiStore.getState().language !== language) useUiStore.setState({ language });
});

/** Applies the saved theme and follows the OS setting while the theme is 'system'. */
export function initTheme() {
  applyTheme(useUiStore.getState().theme);
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', () => {
    if (useUiStore.getState().theme === 'system') applyTheme('system');
  });
}
