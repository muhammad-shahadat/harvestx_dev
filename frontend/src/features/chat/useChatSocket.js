import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { addMessageToCache, chatKeys } from '@/features/chat/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/stores/authStore';

/**
 * `message.created`: adds the message to the open thread (once) and bumps the conversation list. After a reconnect
 * the chat queries are read again, to catch up on what the socket missed. Mount once in `AppLayout`.
 */
export function useChatSocket() {
  const queryClient = useQueryClient();
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || status !== 'authenticated') return undefined;
    const onMessage = (message) => {
      if (!message?.conversation_id) return;
      addMessageToCache(queryClient, message);
      queryClient.invalidateQueries({ queryKey: chatKeys.lists });
    };
    const onConnect = () => queryClient.invalidateQueries({ queryKey: chatKeys.all });
    socket.on('message.created', onMessage);
    socket.on('connect', onConnect);
    return () => {
      socket.off('message.created', onMessage);
      socket.off('connect', onConnect);
    };
  }, [queryClient, status]);
}
