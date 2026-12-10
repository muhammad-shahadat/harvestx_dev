import { useTranslation } from 'react-i18next';
import { Label } from '@/components/ui/label';
import SearchableSelect from '@/components/common/SearchableSelect';
import { useDistricts, useUpazilas } from '@/features/browse/masterData';
import { pickName } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/**
 * District, then upazila. `value` is `{ district_id, upazila_id }` (strings or numbers, '' when empty).
 * Changing the district clears the upazila. Set `showUpazila={false}` for a district-only filter.
 */
export default function LocationPicker({ value, onChange, showUpazila = true, disabled = false }) {
  const { t } = useTranslation();
  const lang = useLang();
  const districtId = value?.district_id ? String(value.district_id) : '';
  const upazilaId = value?.upazila_id ? String(value.upazila_id) : '';
  const districts = useDistricts();
  const upazilas = useUpazilas(districtId);

  const toOptions = (items) =>
    (items ?? []).map((item) => ({
      value: String(item.id),
      label: pickName(item, lang),
      keywords: [item.name_bn, item.name_en],
    }));

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="location-district">{t('location.district')}</Label>
        <SearchableSelect
          id="location-district"
          value={districtId}
          disabled={disabled}
          isLoading={districts.isPending}
          options={toOptions(districts.data)}
          placeholder={t('location.pickDistrict')}
          onChange={(id) => onChange({ district_id: id, upazila_id: '' })}
        />
      </div>
      {showUpazila && (
        <div className="space-y-2">
          <Label htmlFor="location-upazila">{t('location.upazila')}</Label>
          <SearchableSelect
            id="location-upazila"
            value={upazilaId}
            disabled={disabled || !districtId}
            isLoading={Boolean(districtId) && upazilas.isPending}
            options={toOptions(upazilas.data)}
            placeholder={t('location.pickUpazila')}
            onChange={(id) => onChange({ district_id: districtId, upazila_id: id })}
          />
        </div>
      )}
    </div>
  );
}
