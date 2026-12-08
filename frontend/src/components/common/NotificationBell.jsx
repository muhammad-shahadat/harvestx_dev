import { useState } from 'react';
import { Link } from 'react-router';
import { Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import { Skeleton } from '@/components/ui/skeleton';
import NotificationItem from '@/features/notifications/NotificationItem';
import { useLatestNotifications, useMarkAllRead, useUnreadCount } from '@/features/notifications/api';
import { useOpenNotification } from '@/features/notifications/useOpenNotification';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** Unread count on a bell; opens a sheet with the latest 10. */
export default function NotificationBell() {
  const { t } = useTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount();
  const latest = useLatestNotifications(open);
  const markAll = useMarkAllRead();
  const openNotification = useOpenNotification();
  const count = unread.data ?? 0;
  const badge = count > 99 ? `${toLocaleDigits(99, lang)}+` : toLocaleDigits(count, lang);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative size-11"
        aria-label={count > 0 ? t('notifications.bellWithCount', { count }) : t('nav.notifications')}
        onClick={() => setOpen(true)}
      >
        <Bell className="size-6" aria-hidden="true" />
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute end-0.5 top-0.5 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-xs font-medium text-destructive-foreground"
          >
            {badge}
          </span>
        )}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="flex w-full flex-col gap-0 sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{t('nav.notifications')}</SheetTitle>
            <SheetDescription className="sr-only">{t('notifications.sheetHelp')}</SheetDescription>
          </SheetHeader>
          <div className="flex items-center justify-between gap-2 px-4 pb-2">
            <Link to="/notifications" onClick={() => setOpen(false)} className="min-h-11 content-center text-sm text-primary underline">
              {t('common.seeAll')}
            </Link>
            <LoadingButton
              variant="outline"
              className="h-11"
              pending={markAll.isPending}
              disabled={count === 0}
              onClick={() => markAll.mutate()}
            >
              {t('notifications.markAllRead')}
            </LoadingButton>
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-4">
            {latest.isPending && (
              <div className="space-y-3 p-2" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-14 w-full" />
                ))}
              </div>
            )}
            {latest.isError && <ErrorState error={latest.error} onRetry={latest.refetch} />}
            {latest.data?.items.length === 0 && (
              <EmptyState icon={Bell} title={t('notifications.emptyTitle')} description={t('notifications.emptyText')} />
            )}
            {latest.data?.items.length > 0 && (
              <ul className="space-y-1">
                {latest.data.items.map((n) => (
                  <NotificationItem
                    key={n.id}
                    notification={n}
                    onOpen={(item) => {
                      setOpen(false);
                      openNotification(item);
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
