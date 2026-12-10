import { useTranslation } from 'react-i18next';

/** Text of a field error: an i18n key from the zod schema, or text from the server. */
export function useErrorText() {
  const { t } = useTranslation();
  return (error) => (error?.message ? t(error.message, { defaultValue: error.message }) : null);
}
