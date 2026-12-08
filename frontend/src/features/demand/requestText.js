import { useTranslation } from 'react-i18next';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

/** The unit object a request row carries, for `Quantity` and `PricePerUnit`. */
export const requestUnit = (request) => ({ name_bn: request.unit_name_bn, name_en: request.unit_name_en });

/** "Upazila, District" in the current language (the upazila is optional on older rows). */
export function useRequestPlace() {
  const lang = useLang();
  return (request) =>
    [
      request.upazila_name_bn || request.upazila_name_en
        ? pickName({ name_bn: request.upazila_name_bn, name_en: request.upazila_name_en }, lang)
        : null,
      pickName({ name_bn: request.district_name_bn, name_en: request.district_name_en }, lang),
    ]
      .filter(Boolean)
      .join(', ');
}

/** The business name and type of the buyer: the only buyer details a farmer sees. */
export function useBuyerLabel() {
  const { t } = useTranslation();
  return (buyer) =>
    [buyer?.business_name, buyer?.business_type && t(`applications.businessType.${buyer.business_type}`, { defaultValue: buyer.business_type })]
      .filter(Boolean)
      .join(' · ');
}
