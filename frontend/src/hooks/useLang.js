import { useTranslation } from 'react-i18next';

/** Current language as 'bn' or 'en'. */
export function useLang() {
  const { i18n } = useTranslation();
  return i18n.language === 'en' ? 'en' : 'bn';
}
