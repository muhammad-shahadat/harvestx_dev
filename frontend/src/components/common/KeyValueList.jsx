import { cn } from '@/lib/utils';

/** Label and value rows for detail pages. `items`: [{ label, value }]; rows with an empty value are skipped unless `showEmpty`. */
export default function KeyValueList({ items, showEmpty = false, className }) {
  const rows = items.filter((item) => showEmpty || (item.value !== null && item.value !== undefined && item.value !== ''));
  return (
    <dl className={cn('divide-y', className)}>
      {rows.map((item) => (
        <div key={item.label} className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between sm:gap-4">
          <dt className="text-sm text-muted-foreground">{item.label}</dt>
          <dd className="min-w-0 break-words sm:text-end">{item.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
