import { useTranslation } from 'react-i18next';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useDistricts } from '@/features/browse/masterData';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

const NONE = '__none__';

/** District select. `value` is an id as text or ''. With `noneLabel` the first option clears the choice. */
export default function DistrictSelect({ id, value, onChange, noneLabel, disabled, 'aria-label': ariaLabel }) {
  const { t } = useTranslation();
  const lang = useLang();
  const districts = useDistricts();
  return (
    <Select
      value={value ? String(value) : noneLabel ? NONE : ''}
      onValueChange={(next) => onChange(next === NONE ? '' : next)}
      disabled={disabled || districts.isPending}
    >
      <SelectTrigger id={id} aria-label={ariaLabel} className="h-11 w-full">
        <SelectValue placeholder={t('location.pickDistrict')} />
      </SelectTrigger>
      <SelectContent>
        {noneLabel && <SelectItem value={NONE}>{noneLabel}</SelectItem>}
        {(districts.data ?? []).map((district) => (
          <SelectItem key={district.id} value={String(district.id)}>
            {pickName(district, lang)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
