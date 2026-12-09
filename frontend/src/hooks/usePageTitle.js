import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { pageTitleKey } from '@/lib/pageTitles';

/** Sets document.title from the route: "<page> · HarvestX". Re-runs when the language changes. */
export function usePageTitle() {
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation();
  useEffect(() => {
    const key = pageTitleKey(pathname);
    document.title = key === 'home' ? t('pageTitle.home') : `${t(`pageTitle.${key}`)} · ${t('common.appName')}`;
  }, [pathname, t, i18n.language]);
}
