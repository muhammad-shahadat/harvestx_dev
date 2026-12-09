import { ExternalLink, Image as ImageIcon, Phone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Quantity from '@/components/common/Quantity';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useUnitFor } from '@/features/listings/unitLookup';
import { placeText } from '@/features/logistics/logisticsRules';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';
import { openUrlInNewTab } from '@/lib/openBlob';

/** The place of a row, in the current language. */
export function Place({ place }) {
  const lang = useLang();
  return <>{placeText(place, lang)}</>;
}

/** "Tomato · 120 kg" for any row with `crop_name_*`, `quantity` and `unit_code`. */
export function CropQuantity({ row, className }) {
  const lang = useLang();
  const unit = useUnitFor();
  return (
    <span className={className}>
      {pickName({ name_bn: row.crop_name_bn, name_en: row.crop_name_en }, lang)} ·{' '}
      <Quantity value={row.quantity} unit={unit(row)} />
    </span>
  );
}

/** A phone number as a call link, 44 px tall for a thumb. */
export function CallLink({ number, label }) {
  const { t } = useTranslation();
  if (!number) return <span className="text-muted-foreground">{t('logistics.noNumber')}</span>;
  return (
    <Button asChild variant="outline" className="h-11 justify-start gap-2">
      <a href={`tel:${number}`} aria-label={label ? `${label}: ${number}` : number}>
        <Phone className="size-5" aria-hidden="true" />
        <span dir="ltr" className="tabular-nums">
          {number}
        </span>
      </a>
    </Button>
  );
}

/**
 * Buttons that open private photos from the short links the server put in the answer. Nothing is loaded until a button
 * is pressed; the link is used once and never shown as text. `items`: [{ file: { url } | null }].
 */
export function FileLinks({ items, label }) {
  const { t } = useTranslation();
  const lang = useLang();
  const withFile = (items ?? []).filter((item) => item.file?.url);
  if (withFile.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {withFile.map((item, index) => (
        <li key={item.id ?? index}>
          <Button
            type="button"
            variant="outline"
            className="h-11 gap-2"
            onClick={() => openUrlInNewTab(item.file.url)}
          >
            <ImageIcon className="size-5" aria-hidden="true" />
            {t('logistics.openPhoto', {
              n: new Intl.NumberFormat(lang === 'bn' ? 'bn-BD' : 'en-US').format(index + 1),
            })}
            <ExternalLink className="size-4" aria-hidden="true" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * A group of big radio rows (44 px, a whole row to tap). `options`: [{ value, label, hint? }]. `columns` puts short
 * choices (grades) side by side.
 */
export function ChoiceGroup({
  legend,
  value,
  onChange,
  options,
  name,
  columns = 1,
  error,
  disabled,
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <RadioGroup
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        className={columns === 3 ? 'grid-cols-3' : columns === 2 ? 'grid-cols-2' : undefined}
        aria-invalid={error ? true : undefined}
      >
        {options.map((option) => (
          <Label
            key={option.value}
            htmlFor={`${name}-${option.value}`}
            className="flex min-h-11 items-center gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-secondary"
          >
            <RadioGroupItem id={`${name}-${option.value}`} value={option.value} />
            <span className="min-w-0">
              <span className="block font-medium">{option.label}</span>
              {option.hint && (
                <span className="block text-sm font-normal text-muted-foreground">
                  {option.hint}
                </span>
              )}
            </span>
          </Label>
        ))}
      </RadioGroup>
      {error && <p className="text-sm text-destructive-text">{error}</p>}
    </fieldset>
  );
}
