import RelativeTime from '@/components/common/RelativeTime';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';

/**
 * Status history or shipment events, newest first.
 * `items`: [{ id, title, description?, at (UTC ISO), badge? }]. Pass them in the order the server sends them.
 */
export default function Timeline({ items, empty }) {
  if (!items?.length) return empty ?? <EmptyState />;
  return (
    <ol className="space-y-0">
      {items.map((item, index) => (
        <li key={item.id} className="relative flex gap-3 pb-6 last:pb-0">
          {index < items.length - 1 && (
            <span className="absolute start-[0.4375rem] top-4 h-full w-px bg-border" aria-hidden="true" />
          )}
          <span
            className={
              index === 0
                ? 'mt-1.5 size-3.5 shrink-0 rounded-full bg-primary'
                : 'mt-1.5 size-3.5 shrink-0 rounded-full border-2 border-border bg-card'
            }
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{item.title}</p>
              {item.badge}
            </div>
            {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}
            <p className="text-sm text-muted-foreground">
              <RelativeTime value={item.at} /> · <DateTime value={item.at} />
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
