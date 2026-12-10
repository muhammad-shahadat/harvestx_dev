import { formatDateTime } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** UTC ISO instant shown in Asia/Dhaka. */
export default function DateTime({ value, className }) {
  const lang = useLang();
  if (!value) return null;
  return (
    <time dateTime={value} className={className}>
      {formatDateTime(value, lang)}
    </time>
  );
}
