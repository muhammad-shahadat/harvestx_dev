import { ShieldAlert, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/**
 * The full chat, oldest message first (the server's order for this endpoint). The reported message is marked.
 * "Load more" reads the next page and is recorded again. The text lives only in the parent's state.
 */
export default function TranscriptCard({ conversation, items, hasMore, loadingMore, reportedMessageId, onLoadMore }) {
  const { t } = useTranslation();
  const senderOf = (message) => {
    if (message.sender_id === conversation.buyer?.id) return `${t('admin.reports.buyer')}: ${conversation.buyer.full_name}`;
    if (message.sender_id === conversation.farmer?.id) return `${t('admin.reports.farmer')}: ${conversation.farmer.full_name}`;
    return t('admin.reports.unknownSender');
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldAlert className="size-5" aria-hidden="true" />
          {t('admin.reports.chatTitle')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert>
          <TriangleAlert aria-hidden="true" />
          <AlertDescription>{t('admin.reports.recordedNotice')}</AlertDescription>
        </Alert>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('admin.reports.noMessages')}</p>
        ) : (
          <ol className="space-y-3">
            {items.map((message) => {
              const reported = message.id === reportedMessageId;
              return (
                <li key={message.id} className={cn('rounded-lg border p-3', reported && 'border-warning bg-warning-bg')}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">{senderOf(message)}</span>
                    <DateTime value={message.created_at} />
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words">{message.body}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {reported && <Badge variant="warning">{t('admin.reports.reportedMessage')}</Badge>}
                    {message.was_masked && <Badge variant="neutral">{t('admin.reports.wasMasked')}</Badge>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {hasMore && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{t('admin.reports.loadMoreHelp')}</p>
            <LoadingButton variant="outline" className="h-11" pending={loadingMore} onClick={onLoadMore}>
              {t('common.loadMore')}
            </LoadingButton>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
