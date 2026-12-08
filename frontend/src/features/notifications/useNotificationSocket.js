import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/stores/authStore';
import { ME_KEY } from '@/features/auth/api';
import { notificationKeys } from '@/features/notifications/api';
import { notificationText } from '@/features/notifications/notificationText';
import { useLang } from '@/hooks/useLang';

/**
 * Listens for `notification.created`: refreshes the bell and lists, shows a toast, and for `application.*`
 * reads GET /users/me again (the role may have changed). Mount once in each layout.
 */
export function useNotificationSocket() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const lang = useLang();
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || status !== 'authenticated') return undefined;
    const onCreated = (notification) => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
      if (notification?.type?.startsWith('application.')) {
        queryClient.invalidateQueries({ queryKey: ME_KEY });
        queryClient.invalidateQueries({ queryKey: ['applications'] });
        queryClient.invalidateQueries({ queryKey: ['dashboards'] });
      }
      toast(notificationText(notification, t, lang));
    };
    socket.on('notification.created', onCreated);
    return () => socket.off('notification.created', onCreated);
  }, [queryClient, status, t, lang]);
}
