import { formatMoney } from '@/lib/format';
import { useLang } from '@/hooks/useLang';
import { cn } from '@/lib/utils';

const SIZES = { sm: 'text-sm', md: 'text-base', lg: 'text-xl font-semibold', xl: 'text-2xl font-semibold' };

/** Shows the money string the server sent. It never computes. */
export default function Money({ value, size = 'md', className }) {
  const lang = useLang();
  return <span className={cn('tabular-nums', SIZES[size], className)}>{formatMoney(value, lang)}</span>;
}
