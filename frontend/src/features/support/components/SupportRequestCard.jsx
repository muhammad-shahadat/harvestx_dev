import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import RelativeTime from '@/components/common/RelativeTime';
import StatusBadge from '@/components/common/StatusBadge';
import { Card } from '@/components/ui/card';

/** One request of /support. */
export default function SupportRequestCard({ request }) {
  const { t } = useTranslation();
  return (
    <li>
      <Card className="transition-colors hover:bg-accent">
        <Link to={`/support/${request.id}`} className="block space-y-2 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="min-w-0 break-words text-lg font-semibold">{request.subject}</h2>
            <StatusBadge kind="support" value={request.status} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              {request.order_number
                ? `${t('orders.card.number')} ${request.order_number}`
                : request.conversation_id
                  ? t('support.card.aboutChat')
                  : t('support.card.general')}
            </span>
            <RelativeTime value={request.updated_at} />
          </div>
        </Link>
      </Card>
    </li>
  );
}
