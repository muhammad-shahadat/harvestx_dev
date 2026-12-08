import { useState } from 'react';
import { ShieldBan } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useSearchParams } from 'react-router';
import { useBlocks, useUnblockUser } from '@/features/chat/api';
import { partyName } from '@/features/chat/messages';
import RelativeTime from '@/components/common/RelativeTime';
import { getErrorMessage } from '@/lib/errors';

/** /account/blocks: the people I blocked, each with an unblock button. */
export default function BlocksPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const query = useBlocks(page);
  const unblock = useUnblockUser();
  const [target, setTarget] = useState(null);

  function confirm() {
    unblock.mutate(target.user_id, {
      onSuccess: () => {
        toast.success(t('chat.unblocked'));
        setTarget(null);
      },
      onError: (err) => {
        toast.error(getErrorMessage(err, t));
        setTarget(null);
      },
    });
  }

  let body;
  if (query.isPending) {
    body = <CardGridSkeleton count={3} />;
  } else if (query.isError) {
    body = <ErrorState error={query.error} onRetry={query.refetch} />;
  } else if (query.data.items.length === 0) {
    body = <EmptyState icon={ShieldBan} title={t('blocks.emptyTitle')} description={t('blocks.emptyText')} />;
  } else {
    body = (
      <>
        <ul className="space-y-3">
          {query.data.items.map((item) => (
            <li key={item.user_id}>
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0 space-y-1">
                    <p className="truncate font-medium">{partyName(item)}</p>
                    <p className="text-sm text-muted-foreground">
                      {t('blocks.since')} <RelativeTime value={item.created_at} />
                    </p>
                  </div>
                  <Button variant="outline" className="h-11" onClick={() => setTarget(item)}>
                    {t('chat.unblock')}
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
        <Pagination pagination={query.data.pagination} />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('account.links.blocks')} subtitle={t('blocks.subtitle')} backTo="/account" />
      {body}
      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(open) => !open && setTarget(null)}
        title={t('blocks.unblockTitle', { name: target ? partyName(target) : '' })}
        description={t('blocks.unblockText')}
        confirmText={t('chat.unblock')}
        pending={unblock.isPending}
        onConfirm={confirm}
      />
    </div>
  );
}
