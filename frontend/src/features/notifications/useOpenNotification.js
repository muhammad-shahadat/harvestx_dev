import { useNavigate } from 'react-router';
import { useAuthStore } from '@/stores/authStore';
import { useMarkRead } from '@/features/notifications/api';
import { notificationLink } from '@/features/notifications/notificationLink';

/** Returns `open(notification)`: marks it read (at once, on screen) and goes to the linked record. */
export function useOpenNotification() {
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.user?.role);
  const { mutate } = useMarkRead();
  return (notification) => {
    if (!notification.read_at) mutate(notification.id);
    navigate(notificationLink(notification, role));
  };
}
