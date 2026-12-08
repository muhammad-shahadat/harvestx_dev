import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  useBlockUser,
  useConversation,
  useMarkConversationRead,
  useMessages,
  useSendMessage,
  useUnblockUser,
} from '@/features/chat/api';
import Composer from '@/features/chat/components/Composer';
import ConversationHeader from '@/features/chat/components/ConversationHeader';
import MessageBubble from '@/features/chat/components/MessageBubble';
import OrderButton from '@/features/chat/components/OrderButton';
import { flattenMessages, partyName } from '@/features/chat/messages';
import ReportDialog from '@/features/reports/components/ReportDialog';
import { getErrorMessage, isApiError } from '@/lib/errors';
import { useAuthStore } from '@/stores/authStore';

let nextKey = 0;

function Thread({ id }) {
  const { t } = useTranslation();
  const me = useAuthStore((s) => s.user);
  const conversation = useConversation(id);
  const messagesQuery = useMessages(id);
  const send = useSendMessage(id);
  const markRead = useMarkConversationRead();
  const block = useBlockUser();
  const unblock = useUnblockUser();

  // Messages being sent or that failed. They live here, not in the cache: the server has not accepted them yet.
  const [pending, setPending] = useState([]);
  const [reportingMessage, setReportingMessage] = useState(null);
  const [reportingUser, setReportingUser] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const bottomRef = useRef(null);
  const readFor = useRef(undefined);

  const messages = useMemo(() => flattenMessages(messagesQuery.data), [messagesQuery.data]);
  const newestId = messages.at(-1)?.id;
  const lastOtherId = [...messages].reverse().find((m) => m.sender_id !== me?.id)?.id ?? null;

  // Read marker: when the thread is opened, and again when a new message from the other side arrives.
  useEffect(() => {
    if (!conversation.data || !messagesQuery.data) return;
    if (readFor.current === undefined || (lastOtherId && lastOtherId !== readFor.current)) {
      readFor.current = lastOtherId;
      if (lastOtherId) markRead.mutate(id);
    }
  }, [conversation.data, messagesQuery.data, lastOtherId, id, markRead]);

  // Newest at the bottom: scroll down when the newest message or the pending list changes, not when older ones load.
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [newestId, pending.length]);

  async function sendText(text, key = `p${(nextKey += 1)}`) {
    setPending((list) =>
      list.some((p) => p.key === key)
        ? list.map((p) => (p.key === key ? { ...p, state: 'sending', error: null } : p))
        : [...list, { key, body: text, state: 'sending', error: null }],
    );
    try {
      await send.mutateAsync(text);
      setPending((list) => list.filter((p) => p.key !== key));
    } catch (err) {
      setPending((list) =>
        list.map((p) => (p.key === key ? { ...p, state: 'failed', error: getErrorMessage(err, t) } : p)),
      );
    }
  }

  function confirmBlock() {
    block.mutate(conversation.data.counterpart.id, {
      onSuccess: () => {
        toast.success(t('chat.blocked'));
        setBlocking(false);
      },
      onError: (err) => {
        toast.error(getErrorMessage(err, t));
        setBlocking(false);
      },
    });
  }

  if (conversation.isPending || messagesQuery.isPending) return <PageSkeleton />;
  const error = conversation.error ?? messagesQuery.error;
  if (error) {
    if (isApiError(error) && error.status === 404) return <NotFoundState />;
    return (
      <ErrorState
        error={error}
        onRetry={() => {
          conversation.refetch();
          messagesQuery.refetch();
        }}
      />
    );
  }

  const data = conversation.data;
  const isBuyer = data.my_role === 'buyer';
  const suspended = me?.account_status === 'suspended';

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/chats" className="inline-flex min-h-11 items-center gap-1 text-sm text-primary md:hidden">
        <ArrowLeft className="size-5" aria-hidden="true" />
        {t('chat.allChats')}
      </Link>
      <ConversationHeader
        conversation={data}
        onReportUser={() => setReportingUser(true)}
        onBlockUser={() => setBlocking(true)}
      />
      {isBuyer && <OrderButton conversationId={id} suspended={suspended} />}

      {messagesQuery.hasNextPage && (
        <div className="flex justify-center">
          <LoadingButton
            variant="outline"
            className="h-11"
            pending={messagesQuery.isFetchingNextPage}
            onClick={() => messagesQuery.fetchNextPage()}
          >
            {t('chat.loadOlder')}
          </LoadingButton>
        </div>
      )}

      {messages.length === 0 && pending.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">{t('chat.noMessages')}</p>
      ) : (
        <ul className="space-y-4" aria-label={t('chat.messages')}>
          {messages.map((message) => {
            const mine = message.sender_id === me?.id;
            return (
              <MessageBubble
                key={message.id}
                message={message}
                mine={mine}
                onReport={mine ? undefined : setReportingMessage}
              />
            );
          })}
          {pending.map((p) => (
            <MessageBubble
              key={p.key}
              message={{ body: p.body }}
              mine
              pending={p.state}
              failedText={p.error}
              onRetry={() => sendText(p.body, p.key)}
              onRemove={() => setPending((list) => list.filter((x) => x.key !== p.key))}
            />
          ))}
        </ul>
      )}
      <div ref={bottomRef} />

      <div className="sticky bottom-14 z-10 -mx-4 border-t bg-background px-4 py-3 md:-mx-6 md:px-6 lg:bottom-0 lg:mx-0 lg:px-0">
        {data.can_send ? (
          <Composer onSend={sendText} />
        ) : data.blocked_by_me ? (
          <Alert>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              {t('chat.youBlocked', { name: partyName(data.counterpart) })}
              <LoadingButton
                variant="outline"
                className="h-11"
                pending={unblock.isPending}
                onClick={() =>
                  unblock.mutate(data.counterpart.id, {
                    onSuccess: () => toast.success(t('chat.unblocked')),
                    onError: (err) => toast.error(getErrorMessage(err, t)),
                  })
                }
              >
                {t('chat.unblock')}
              </LoadingButton>
            </AlertDescription>
          </Alert>
        ) : (
          <Alert variant="destructive">
            <AlertDescription>{t('errors.CHAT_BLOCKED')}</AlertDescription>
          </Alert>
        )}
      </div>

      <ReportDialog
        open={Boolean(reportingMessage)}
        onOpenChange={(open) => !open && setReportingMessage(null)}
        targetType="message"
        targetId={reportingMessage?.id}
      />
      <ReportDialog
        open={reportingUser}
        onOpenChange={setReportingUser}
        targetType="user"
        targetId={data.counterpart.id}
      />
      <ConfirmDialog
        open={blocking}
        onOpenChange={setBlocking}
        title={t('chat.blockTitle', { name: partyName(data.counterpart) })}
        description={t('chat.blockText')}
        confirmText={t('chat.blockUser')}
        destructive
        pending={block.isPending}
        onConfirm={confirmBlock}
      />
    </div>
  );
}

/** /chats/:id: header with the listing or offer, messages (newest at the bottom), composer. */
export default function ChatPage() {
  const { id } = useParams();
  // Keyed by id, so moving to another thread starts with fresh state.
  return <Thread key={id} id={id} />;
}
