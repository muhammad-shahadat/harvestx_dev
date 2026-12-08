import { useTranslation } from 'react-i18next';
import KeyValueList from '@/components/common/KeyValueList';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import { useLang } from '@/hooks/useLang';
import { requestUnit, useBuyerLabel, useRequestPlace } from '@/features/demand/requestText';
import { formatDate, pickName } from '@/lib/format';

/** Details of a demand request as label and value rows. `showBuyer` adds the business name and type. */
export default function RequestFacts({ request, showBuyer = false }) {
  const { t } = useTranslation();
  const lang = useLang();
  const place = useRequestPlace();
  const buyerLabel = useBuyerLabel();
  const unit = requestUnit(request);
  return (
    <KeyValueList
      items={[
        { label: t('demand.fields.crop'), value: pickName({ name_bn: request.crop_name_bn, name_en: request.crop_name_en }, lang) },
        { label: t('demand.fields.quantity'), value: <Quantity value={request.quantity} unit={unit} /> },
        {
          label: t('demand.fields.targetPrice'),
          value: request.max_price_per_unit ? <PricePerUnit value={request.max_price_per_unit} unit={unit} /> : t('demand.noTargetPrice'),
        },
        { label: t('demand.fields.place'), value: place(request) },
        { label: t('demand.fields.requiredBy'), value: formatDate(request.required_by, lang) },
        { label: t('demand.fields.buyer'), value: showBuyer ? buyerLabel(request.buyer) : null },
        { label: t('demand.fields.notes'), value: request.notes && <span className="whitespace-pre-line">{request.notes}</span> },
      ]}
    />
  );
}
