import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/** Dashboard number with a label and an icon. `value` is what to show (already formatted); `to` makes the card a link. */
export default function StatCard({ label, value, icon: Icon, to, className }) {
  const content = (
    <Card className={cn(to && 'transition-colors hover:bg-accent', className)}>
      <CardContent className="flex items-start justify-between gap-3 pt-6">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="text-2xl font-semibold tabular-nums">{value}</p>
        </div>
        {Icon && <Icon className="size-6 shrink-0 text-primary" aria-hidden="true" />}
      </CardContent>
    </Card>
  );
  return to ? (
    <Link to={to} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring">
      {content}
    </Link>
  ) : (
    content
  );
}
