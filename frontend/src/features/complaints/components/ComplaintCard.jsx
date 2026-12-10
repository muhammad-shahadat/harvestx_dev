import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import Quantity from '@/components/common/Quantity';
import RelativeTime from '@/components/common/RelativeTime';
import StatusBadge from '@/components/common/StatusBadge';
import { Card } from '@/components/ui/card';

/** One complaint of /complaints. `unit` is the unit object (or code text) of the order's item. */
export default function ComplaintCard({ complaint, unit }) {
  const { t } = useTranslation();
  return (
    <li>
      <Card className="transition-colors hover:bg-accent">
        <Link to={`/complaints/${complaint.id}`} className="block space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {t('orders.card.number')}{' '}
                <span className="tabular-nums text-foreground">{complaint.order_number}</span>
              </p>
              <h2 className="text-lg font-semibold">{t(`complaints.types.${complaint.type}`)}</h2>
            </div>
            <StatusBadge kind="complaint" value={complaint.status} />
          </div>
          <p className="line-clamp-2 text-sm">{complaint.description}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              {t('complaints.card.affected')}:{' '}
              <Quantity value={complaint.affected_quantity} unit={unit} className="text-foreground" />
            </span>
            <span>
              {t(`complaints.card.role.${complaint.my_role}`)} · <RelativeTime value={complaint.created_at} />
            </span>
          </div>
        </Link>
      </Card>
    </li>
  );
}
