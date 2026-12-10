import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

/**
 * What the HarvestX team decided: the outcome in words, the reason they gave, and when. Shown only once the complaint is
 * resolved. The server gives no amounts to the parties here; refunds appear in the buyer's payments and the farmer's
 * settlement.
 */
export default function ComplaintResolutionCard({ complaint }) {
  const { t } = useTranslation();
  if (complaint.status !== 'resolved') return null;
  const meaning = t(`complaints.resolution.meaning.${complaint.my_role}.${complaint.resolution}`, { defaultValue: '' });
  return (
    <Alert>
      <CircleCheck aria-hidden="true" />
      <AlertTitle>{t('complaints.resolution.title')}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p className="font-medium text-foreground">
          {t(`complaints.resolution.outcome.${complaint.resolution}`, { defaultValue: complaint.resolution })}
        </p>
        {meaning && <p>{meaning}</p>}
        {complaint.resolution_reason && (
          <p>
            <span className="font-medium text-foreground">{t('complaints.resolution.reason')}:</span>{' '}
            <span className="whitespace-pre-wrap break-words">{complaint.resolution_reason}</span>
          </p>
        )}
        <p className="text-sm">
          {t('complaints.resolution.on')} <DateTime value={complaint.resolved_at} />
        </p>
      </AlertDescription>
    </Alert>
  );
}
