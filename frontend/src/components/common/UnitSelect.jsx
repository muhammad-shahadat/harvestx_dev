import { useTranslation } from 'react-i18next';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUnits } from '@/features/browse/masterData';
import { pickName } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** Unit select. `value` is the unit id as a string or ''. */
export default function UnitSelect({ id, value, onChange, disabled }) {
  const { t } = useTranslation();
  const lang = useLang();
  const units = useUnits();
  return (
    <Select
      value={value ? String(value) : ''}
      onValueChange={onChange}
      disabled={disabled || units.isPending}
    >
      <SelectTrigger id={id} className="h-11 w-full">
        <SelectValue placeholder={t('unit.pick')} />
      </SelectTrigger>
      <SelectContent>
        {(units.data ?? [])
          .filter((unit) => unit.is_active !== false)
          .map((unit) => (
            <SelectItem key={unit.id} value={String(unit.id)}>
              {pickName(unit, lang)}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}
