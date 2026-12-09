import { Link, useSearchParams } from 'react-router';
import { LifeBuoy, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SUPPORT_STATUSES, useSupportRequests } from '@/features/support/api';
import SupportRequestCard from '@/features/support/components/SupportRequestCard';

const statusFromParam = (value) => (SUPPORT_STATUSES.includes(value) ? value : null);

/** /support: the user's own support requests, filtered by one status (`status=` in the URL), paged. */
export default function SupportPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const status = statusFromParam(params.get('status'));
  const requests = useSupportRequests({ status, page });

  function onTab(value) {
    const copy = new URLSearchParams(params);
    copy.delete('page');
    if (value === 'all') copy.delete('status');
    else copy.set('status', value);
    setParams(copy);
  }

  let body;
  if (requests.isPending) {
    body = <CardGridSkeleton count={4} />;
  } else if (requests.isError) {
    body = <ErrorState error={requests.error} onRetry={requests.refetch} />;
  } else if (requests.data.items.length === 0) {
    body = (
      <EmptyState
        icon={LifeBuoy}
        title={status ? t('support.emptyStatus') : t('support.empty')}
        description={status ? t('support.emptyStatusHelp') : t('support.emptyHelp')}
      />
    );
  } else {
    body = (
      <ul className="grid gap-4 lg:grid-cols-2">
        {requests.data.items.map((request) => (
          <SupportRequestCard key={request.id} request={request} />
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('support.title')}
        subtitle={t('support.subtitle')}
        actions={
          <Button asChild className="h-11">
            <Link to="/support/new">
              <Plus className="size-4" aria-hidden="true" />
              {t('support.new')}
            </Link>
          </Button>
        }
      />
      <Tabs value={status ?? 'all'} onValueChange={onTab}>
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto w-max">
            {['all', ...SUPPORT_STATUSES].map((key) => (
              <TabsTrigger key={key} value={key} className="min-h-11 px-3">
                {key === 'all' ? t('support.tabs.all') : t(`status.support.${key}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      {body}
      {requests.data && <Pagination pagination={requests.data.pagination} />}
    </div>
  );
}
