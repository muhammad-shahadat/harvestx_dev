import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import PolicyVersions from '@/features/orders/components/PolicyVersions';

/** The policy versions this order was placed under. `policies` is the query result of useOrderPolicies. */
export default function OrderPoliciesCard({ policies }) {
  const { t } = useTranslation();
  let body;
  if (policies.isPending) body = <Skeleton className="h-24 w-full" />;
  else if (policies.isError)
    body = <ErrorState error={policies.error} onRetry={policies.refetch} />;
  else body = <PolicyVersions policies={policies.data} />;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.policies.title')}</CardTitle>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
