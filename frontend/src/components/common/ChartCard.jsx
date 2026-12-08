import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer } from '@/components/ui/chart';
import { Skeleton } from '@/components/ui/skeleton';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';

/**
 * shadcn chart in a card. `config` is the shadcn ChartConfig; the Recharts chart goes in `children`
 * (one single chart element). Shows a skeleton while loading, the empty state when `isEmpty`.
 */
export default function ChartCard({ title, config, children, isLoading, isEmpty, error, onRetry }) {
  let body;
  if (isLoading) body = <Skeleton className="h-64 w-full" />;
  else if (error) body = <ErrorState error={error} onRetry={onRetry} />;
  else if (isEmpty) body = <EmptyState />;
  else
    body = (
      <ChartContainer config={config} className="h-64 w-full">
        {children}
      </ChartContainer>
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
