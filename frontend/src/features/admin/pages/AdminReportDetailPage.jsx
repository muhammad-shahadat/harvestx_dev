import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { CheckCheck, ExternalLink, MessagesSquare, Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAdminReport, useReadTranscript, useResolveReport, useStartReportReview } from '@/features/admin/api';
import ReadChatDialog from '@/features/admin/components/ReadChatDialog';
import ReportTarget from '@/features/admin/components/ReportTarget';
import ResolveReportDialog from '@/features/admin/components/ResolveReportDialog';
import TranscriptCard from '@/features/admin/components/TranscriptCard';
import { isReportOpen, reportConversationId, targetLink } from '@/features/admin/moderation';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useAccess } from '@/features/auth/useAccess';
import { isApiError } from '@/lib/errors';

/**
 * /admin/reports/:id: what was reported, the actions, and (for a message) the recorded read of the whole chat.
 * The chat text and the reason stay in this component's state: nothing is cached, and leaving the page drops them.
 */
export default function AdminReportDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const errorMessage = useErrorMessage();
  const { can } = useAccess();
  const report = useAdminReport(id);
  const start = useStartReportReview();
  const resolve = useResolveReport();
  const read = useReadTranscript();
  const [dialog, setDialog] = useState(null); // 'resolve' | 'chat'
  const [chat, setChat] = useState(null); // { reason, conversation, items, next_cursor }

  // Another report: forget the chat of this one.
  useEffect(() => () => setChat(null), [id]);

  if (report.isPending) return <PageSkeleton />;
  if (report.isError) {
    return isApiError(report.error) && report.error.status === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState error={report.error} onRetry={report.refetch} />
    );
  }

  const data = report.data;
  const open = isReportOpen(data);
  const conversationId = reportConversationId(data);
  const link = targetLink(data, can);
  const busy = start.isPending || resolve.isPending;

  function startReview() {
    start.mutate(id, {
      onSuccess: () => toast.success(t('admin.reports.started')),
      onError: (err) => toast.error(errorMessage(err)),
    });
  }

  async function resolveReport(values) {
    await resolve.mutateAsync({ id, ...values });
    setChat(null);
    setDialog(null);
    toast.success(t('admin.reports.resolved'));
  }

  async function openChat(reason) {
    const page = await read.mutateAsync({ conversationId, reason, reportId: id });
    setChat({ reason, conversation: page.conversation, items: page.items, next_cursor: page.next_cursor });
    setDialog(null);
  }

  function loadMore() {
    read.mutate(
      { conversationId, reason: chat.reason, reportId: id, cursor: chat.next_cursor },
      {
        onSuccess: (page) =>
          setChat((current) => ({ ...current, items: [...current.items, ...page.items], next_cursor: page.next_cursor })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${t(`reports.target.${data.target_type}`)} · ${t(`reports.reasons.${data.reason}`, { defaultValue: data.reason })}`}
        subtitle={t('admin.reports.sentBy', { name: data.reporter?.full_name })}
        backTo="/admin/reports"
        badge={<StatusBadge kind="report" value={data.status} />}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.reports.reportTitle')}</CardTitle>
            </CardHeader>
            <CardContent>
              <KeyValueList
                items={[
                  { label: t('admin.reports.reporter'), value: data.reporter?.full_name },
                  { label: t('admin.reports.sent'), value: <DateTime value={data.created_at} /> },
                  { label: t('admin.reports.note'), value: data.note },
                  { label: t('admin.reports.outcome'), value: data.outcome },
                  { label: t('admin.reports.handledAt'), value: data.handled_at ? <DateTime value={data.handled_at} /> : null },
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.reports.targetTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <ReportTarget type={data.target_type} target={data.target} />
              {link && (
                <Button asChild variant="outline" className="h-11">
                  <Link to={link.to}>
                    <ExternalLink className="size-5" aria-hidden="true" />
                    {t(`admin.reports.open.${link.label}`)}
                  </Link>
                </Button>
              )}
            </CardContent>
          </Card>
          {chat && (
            <TranscriptCard
              conversation={chat.conversation}
              items={chat.items}
              hasMore={chat.next_cursor !== null}
              loadingMore={read.isPending}
              reportedMessageId={data.target_id}
              onLoadMore={loadMore}
            />
          )}
        </div>

        <aside className="lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.reports.actions')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {open ? (
                <>
                  {data.status === 'open' && (
                    <div className="space-y-2">
                      <p className="text-sm text-muted-foreground">{t('admin.reports.startHelp')}</p>
                      <LoadingButton variant="outline" className="h-11 w-full" pending={start.isPending} disabled={busy} onClick={startReview}>
                        <Play className="size-5" aria-hidden="true" />
                        {t('admin.reports.startReview')}
                      </LoadingButton>
                    </div>
                  )}
                  {conversationId && !chat && (
                    <div className="space-y-2">
                      <p className="text-sm text-muted-foreground">{t('admin.reports.readChatHelp')}</p>
                      <Button variant="outline" className="h-11 w-full" onClick={() => setDialog('chat')}>
                        <MessagesSquare className="size-5" aria-hidden="true" />
                        {t('admin.reports.readChat')}
                      </Button>
                    </div>
                  )}
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">{t('admin.reports.resolveHelp')}</p>
                    <Button className="h-11 w-full" disabled={busy} onClick={() => setDialog('resolve')}>
                      <CheckCheck className="size-5" aria-hidden="true" />
                      {t('admin.reports.resolve')}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-sm">{t('admin.reports.closed')}</p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      <ResolveReportDialog open={dialog === 'resolve'} onOpenChange={(next) => !next && setDialog(null)} onSubmit={resolveReport} />
      <ReadChatDialog open={dialog === 'chat'} onOpenChange={(next) => !next && setDialog(null)} onSubmit={openChat} />
    </div>
  );
}
