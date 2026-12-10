import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import KeyValueList from '@/components/common/KeyValueList';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import { useLang } from '@/hooks/useLang';
import { formatDate, pickName, toLocaleDigits } from '@/lib/format';

/**
 * What a report is about. A message target shows only that message (the rest of the chat needs the recorded read).
 * `target` is null when the record is gone.
 */
export default function ReportTarget({ type, target }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (!target) return <p className="text-sm text-muted-foreground">{t('admin.reports.targetGone')}</p>;
  const crop = pickName({ name_bn: target.crop_name_bn, name_en: target.crop_name_en }, lang);

  const rows = {
    listing: [
      { label: t('admin.listings.crop'), value: crop },
      { label: t('admin.listings.fields.variety'), value: target.variety },
      { label: t('admin.listings.fields.description'), value: target.description },
      { label: t('admin.listings.fields.pickup_area'), value: target.pickup_area },
      { label: t('admin.listings.status'), value: <StatusBadge kind="listing" value={target.status} /> },
    ],
    message: [
      { label: t('admin.reports.messageText'), value: <span className="whitespace-pre-wrap">{target.body}</span> },
      { label: t('admin.reports.sentAt'), value: <DateTime value={target.created_at} /> },
      { label: t('admin.reports.wasMasked'), value: target.was_masked ? t('common.yes') : t('common.no') },
    ],
    user: [
      { label: t('admin.users.name'), value: target.full_name },
      { label: t('admin.users.business'), value: target.business_name },
      { label: t('admin.users.role'), value: t(`account.roles.${target.role}`, { defaultValue: target.role }) },
      { label: t('admin.users.status'), value: <StatusBadge kind="account" value={target.account_status} /> },
      { label: t('admin.reports.maskingCount'), value: toLocaleDigits(target.masking_event_count, lang) },
    ],
    demand_request: [
      { label: t('admin.listings.crop'), value: crop },
      { label: t('admin.reports.quantity'), value: <Quantity value={target.quantity} unit={target.unit_code} /> },
      { label: t('admin.reports.requiredBy'), value: formatDate(target.required_by, lang) },
      { label: t('admin.reports.notes'), value: target.notes },
      { label: t('admin.listings.status'), value: <StatusBadge kind="demand" value={target.status} /> },
    ],
    demand_offer: [
      { label: t('admin.reports.quantity'), value: <Quantity value={target.quantity} unit={target.unit_code} /> },
      { label: t('admin.reports.price'), value: <PricePerUnit value={target.price_per_unit} unit={target.unit_code} /> },
      { label: t('admin.reports.availableOn'), value: formatDate(target.available_on, lang) },
      { label: t('admin.reports.notes'), value: target.note },
      { label: t('admin.listings.status'), value: <StatusBadge kind="demand" value={target.status} /> },
    ],
  };
  return <KeyValueList items={rows[type] ?? []} />;
}
