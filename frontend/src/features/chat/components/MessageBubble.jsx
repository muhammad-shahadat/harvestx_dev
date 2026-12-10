import { Flag, MoreVertical, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import RelativeTime from '@/components/common/RelativeTime';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

/**
 * One message. `mine` puts it on the right. A message the server saved has `created_at`; a `pending` one is still being
 * sent (or `failed`) and has no time yet. `onReport` is only given for the other party's messages.
 */
export default function MessageBubble({ message, mine, pending, failedText, onReport, onRetry, onRemove }) {
  const { t } = useTranslation();
  return (
    <li className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
      <div className={cn('flex max-w-[85%] items-start gap-1', mine && 'flex-row-reverse')}>
        <div
          className={cn(
            'min-w-0 rounded-2xl px-4 py-2 text-base whitespace-pre-wrap break-words',
            mine ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
            pending && 'opacity-60',
          )}
        >
          {message.body}
        </div>
        {onReport && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={t('chat.messageActions')}>
                <MoreVertical className="size-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align={mine ? 'end' : 'start'}>
              <DropdownMenuItem className="min-h-11" onSelect={() => onReport(message)}>
                <Flag className="size-5" aria-hidden="true" />
                {t('chat.reportMessage')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {message.was_masked && (
        <p className="flex max-w-[85%] items-start gap-1 text-sm text-muted-foreground">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t('chat.masked')}
        </p>
      )}
      {pending === 'sending' && <p className="text-sm text-muted-foreground">{t('chat.sending')}</p>}
      {pending === 'failed' && (
        <div className="flex max-w-[85%] flex-wrap items-center justify-end gap-2" role="alert">
          <p className="text-sm text-destructive-text">{failedText}</p>
          <Button variant="outline" size="sm" className="h-11" onClick={onRetry}>
            {t('chat.retry')}
          </Button>
          <Button variant="ghost" size="sm" className="h-11" onClick={onRemove}>
            {t('chat.discard')}
          </Button>
        </div>
      )}
      {!pending && <RelativeTime value={message.created_at} className="text-sm text-muted-foreground" />}
    </li>
  );
}
