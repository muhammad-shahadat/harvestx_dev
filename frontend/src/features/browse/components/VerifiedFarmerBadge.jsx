import { BadgeCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';

/** "Verified farmer" badge. Every live listing belongs to a verified farmer; `show` lets detail pages pass the server flag. */
export default function VerifiedFarmerBadge({ show }) {
  const { t } = useTranslation();
  if (!show) return null;
  return (
    <Badge variant="success" className="shrink-0 gap-1">
      <BadgeCheck className="size-4" aria-hidden="true" />
      {t('browse.verified')}
    </Badge>
  );
}
