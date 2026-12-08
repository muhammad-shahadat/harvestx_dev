import { Link } from 'react-router';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

/**
 * On the order page of a delivery that was reported: says a problem is open and what it holds up, with a link to the
 * complaints. The order does not carry the complaint id, so the link goes to the list.
 */
export default function ComplaintNotice({ order }) {
  const { t } = useTranslation();
  if (order.acceptance_status !== 'complained') return null;
  return (
    <Alert>
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>{t('complaints.notice.title')}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{t(`complaints.notice.body.${order.my_role}`)}</p>
        <Link to="/complaints" className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline">
          {t('complaints.notice.link')}
        </Link>
      </AlertDescription>
    </Alert>
  );
}
