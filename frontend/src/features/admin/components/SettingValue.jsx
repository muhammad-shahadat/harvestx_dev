import { useTranslation } from 'react-i18next';
import { useLang } from '@/hooks/useLang';
import { formatMoney, toLocaleDigits } from '@/lib/format';

/** A business-setting value as text: numbers and money as the server sent them (digits follow the language). */
export default function SettingValue({ value }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (value === null || value === undefined) return <span>{t('catalogue.settings.useCommission')}</span>;
  if (Array.isArray(value)) return <span className="break-words">{value.join(', ')}</span>;
  if (typeof value === 'object') {
    return value.mode === 'flat' ? (
      <span>{t('catalogue.settings.flat', { amount: formatMoney(value.amount, lang) })}</span>
    ) : (
      <span>{t('catalogue.settings.percentOfSubtotal', { rate: toLocaleDigits(value.rate, lang) })}</span>
    );
  }
  return <span>{toLocaleDigits(String(value), lang)}</span>;
}
