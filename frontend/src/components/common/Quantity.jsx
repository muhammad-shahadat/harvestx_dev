import { formatQuantity } from '@/lib/format';
import { useLang } from '@/hooks/useLang';
import { cn } from '@/lib/utils';

/** Amount plus unit name: "১২০ কেজি". `unit` is an object with name_bn and name_en, or a string. */
export default function Quantity({ value, unit, className }) {
  const lang = useLang();
  return <span className={cn('tabular-nums', className)}>{formatQuantity(value, unit, lang)}</span>;
}
