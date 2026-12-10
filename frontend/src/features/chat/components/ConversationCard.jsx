import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useTranslation } from 'react-i18next';
import RelativeTime from '@/components/common/RelativeTime';
import VerifiedFarmerBadge from '@/features/browse/components/VerifiedFarmerBadge';
import { partyName } from '@/features/chat/messages';
import { useLang } from '@/hooks/useLang';
import { pickName, toLocaleDigits } from '@/lib/format';
import { cn } from '@/lib/utils';

/** One row of /chats: the other party's public name, the crop the chat is about, the time and the unread count. */
export default function ConversationCard({ conversation }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { counterpart, unread_count: unread } = conversation;
  const crop = pickName({ name_bn: conversation.crop_name_bn, name_en: conversation.crop_name_en }, lang);
  return (
    <li>
      <Card className={cn('transition-colors hover:bg-accent', unread > 0 && 'border-primary')}>
        <Link to={`/chats/${conversation.id}`} className="flex min-h-11 items-center gap-3 p-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('truncate text-base', unread > 0 ? 'font-semibold' : 'font-medium')}>
                {partyName(counterpart)}
              </span>
              <VerifiedFarmerBadge show={counterpart.is_verified_farmer} />
            </div>
            <p className="truncate text-sm text-muted-foreground">
              {conversation.offer_id ? t('chat.aboutOffer', { crop }) : t('chat.aboutListing', { crop })}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <RelativeTime
              value={conversation.last_message_at ?? conversation.created_at}
              className="text-sm text-muted-foreground"
            />
            {unread > 0 && (
              <Badge aria-label={t('chat.unreadCount', { count: unread })}>{toLocaleDigits(unread, lang)}</Badge>
            )}
          </div>
        </Link>
      </Card>
    </li>
  );
}
