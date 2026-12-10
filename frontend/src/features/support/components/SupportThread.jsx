import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import SupportAttachmentList from '@/features/support/components/SupportAttachmentList';
import { cn } from '@/lib/utils';

/** One message: who wrote it (you, or "HarvestX support" for staff), when, the text and its files. */
export function SupportMessage({ requestId, message }) {
  const { t } = useTranslation();
  return (
    <li
      className={cn('space-y-2 rounded-lg border p-3', message.is_staff && 'border-primary/40 bg-accent')}
      data-staff={message.is_staff ? 'true' : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          {message.is_staff ? (
            <>
              {t('support.author.staff')}
              <Badge variant="info">{t('support.author.staffBadge')}</Badge>
            </>
          ) : (
            t('support.author.you')
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          <DateTime value={message.created_at} />
        </p>
      </div>
      <p className="whitespace-pre-wrap break-words">{message.body}</p>
      <SupportAttachmentList requestId={requestId} items={message.attachments} />
    </li>
  );
}

/** The messages of a request, oldest first. */
export default function SupportThread({ request }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('support.thread.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {request.messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('support.thread.empty')}</p>
        ) : (
          <ul className="space-y-3">
            {request.messages.map((message) => (
              <SupportMessage key={message.id} requestId={request.id} message={message} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
