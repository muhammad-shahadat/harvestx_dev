import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/lib/errors';

/** Text of an API error: `errors.<CODE>` when translated, else the server message. */
export function useErrorMessage() {
  const { t } = useTranslation();
  return (err) => getErrorMessage(err, t);
}
