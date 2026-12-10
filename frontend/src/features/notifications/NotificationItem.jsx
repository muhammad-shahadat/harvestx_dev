import { useTranslation } from 'react-i18next';
import RelativeTime from '@/components/common/RelativeTime';
import { notificationText } from '@/features/notifications/notificationText';
import { useLang } from '@/hooks/useLang';
import { cn } from '@/lib/utils';

/** One row: unread dot, text, time. Clicking calls `onOpen(notification)`. */
export default function NotificationItem({ notification, onOpen }) {
  const { t } = useTranslation();
  const lang = useLang();
  const unread = !notification.read_at;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(notification)}
        className={cn(
          'flex min-h-14 w-full items-start gap-3 rounded-lg px-3 py-3 text-start hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
          unread && 'bg-secondary/50',
        )}
      >
        <span
          aria-hidden="true"
          className={cn('mt-2 size-2.5 shrink-0 rounded-full', unread ? 'bg-primary' : 'bg-transparent')}
        />
        <span className="min-w-0 flex-1 space-y-1">
          {unread && <span className="sr-only">{t('notifications.unread')}: </span>}
          <span className={cn('block break-words', unread && 'font-medium')}>
            {notificationText(notification, t, lang)}
          </span>
          <RelativeTime value={notification.created_at} className="block text-sm text-muted-foreground" />
        </span>
      </button>
    </li>
  );
}
