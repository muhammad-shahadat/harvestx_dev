import { useSearchParams } from 'react-router';
import { MessageCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { useConversations } from '@/features/chat/api';
import ConversationCard from '@/features/chat/components/ConversationCard';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';

/** /chats: the user's conversations, newest activity first, paged. */
export default function ChatsPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.user?.role);
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const query = useConversations(page);

  let body;
  if (query.isPending) {
    body = <CardGridSkeleton count={4} />;
  } else if (query.isError) {
    body = <ErrorState error={query.error} onRetry={query.refetch} />;
  } else if (query.data.items.length === 0) {
    body = (
      <EmptyState
        icon={MessageCircle}
        title={t('chat.emptyTitle')}
        description={role === ROLES.BUYER ? t('chat.emptyBuyer') : t('chat.emptyFarmer')}
      />
    );
  } else {
    body = (
      <>
        <ul className="space-y-3">
          {query.data.items.map((conversation) => (
            <ConversationCard key={conversation.id} conversation={conversation} />
          ))}
        </ul>
        <Pagination pagination={query.data.pagination} />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('nav.chat')} subtitle={t('chat.subtitle')} />
      {body}
    </div>
  );
}
