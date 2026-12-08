import { Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { isDifferenceDue, isExcessPending } from '@/features/fulfilment/deliveryDecisions';

/**
 * A line in the order page for the buyer while an extra quantity needs them: the decision is open, or the decision was
 * "pay for it" and the difference is not paid yet. The buttons are in the action panel. Nothing else is shown.
 */
export default function ExtraQuantityNotice({ adjustment, payments }) {
  const { t } = useTranslation();
  let key = null;
  if (isExcessPending(adjustment)) key = 'pending';
  else if (isDifferenceDue(adjustment, payments)) key = 'payDue';
  if (!key) return null;
  return (
    <Alert>
      <Scale aria-hidden="true" />
      <AlertTitle>{t(`fulfilment.notice.${key}.title`)}</AlertTitle>
      <AlertDescription>{t(`fulfilment.notice.${key}.body`)}</AlertDescription>
    </Alert>
  );
}
