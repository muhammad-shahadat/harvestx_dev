import { formatPricePerUnit } from '@/lib/format';
import { useLang } from '@/hooks/useLang';
import { cn } from '@/lib/utils';

/** The farmer's asking price: "৳৪৫ / কেজি", bold foreground. Retail prices use RetailPrice instead. */
export default function PricePerUnit({ value, unit, className }) {
  const lang = useLang();
  return (
    <span className={cn('font-semibold tabular-nums text-foreground', className)}>
      {formatPricePerUnit(value, unit, lang)}
    </span>
  );
}
