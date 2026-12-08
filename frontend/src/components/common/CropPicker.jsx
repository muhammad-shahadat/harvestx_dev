import { useTranslation } from 'react-i18next';
import SearchableSelect from '@/components/common/SearchableSelect';
import { useCrops } from '@/features/browse/masterData';
import { pickName } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** Searchable crop select. Finds by Bengali name, English name and aliases. `value` is the crop id as a string or ''. */
export default function CropPicker({ id, value, onChange, disabled }) {
  const { t } = useTranslation();
  const lang = useLang();
  const crops = useCrops();
  const options = (crops.data ?? [])
    .filter((crop) => crop.is_active !== false)
    .map((crop) => ({
      value: String(crop.id),
      label: pickName(crop, lang),
      keywords: [crop.name_bn, crop.name_en, ...(crop.aliases ?? []).map((a) => a.alias)],
    }));
  return (
    <SearchableSelect
      id={id}
      value={value ? String(value) : ''}
      onChange={onChange}
      options={options}
      disabled={disabled}
      isLoading={crops.isPending}
      placeholder={t('crop.pick')}
      searchPlaceholder={t('crop.search')}
    />
  );
}
