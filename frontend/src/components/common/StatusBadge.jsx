import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { statusVariant } from '@/lib/statusMap';

/** `kind` is a key of STATUS_VARIANTS (order, payment, delivery, listing, ...). Label from `status.<kind>.<value>`. */
export default function StatusBadge({ kind, value, className }) {
  const { t } = useTranslation();
  if (!value) return null;
  return (
    <Badge variant={statusVariant(kind, value)} className={className}>
      {t(`status.${kind}.${value}`, { defaultValue: value })}
    </Badge>
  );
}
