import { Controller } from 'react-hook-form';
import { CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';

/** Bengali and English name inputs, the pair every master record has. */
export function NameFields({ register, errors, idPrefix }) {
  const { t } = useTranslation();
  return (
    <>
      <TextField id={`${idPrefix}-name-bn`} label={t('catalogue.nameBn')} error={errors.name_bn} {...register('name_bn')} />
      <TextField id={`${idPrefix}-name-en`} label={t('catalogue.nameEn')} error={errors.name_en} {...register('name_en')} />
    </>
  );
}

/** A labelled on/off switch tied to a boolean form field. */
export function SwitchField({ control, name, label, hint, id, disabled }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div className="min-w-0">
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <Switch id={id} checked={field.value} onCheckedChange={field.onChange} disabled={disabled} />
        )}
      />
    </div>
  );
}

/** Label, a control (children) and the field error. For selects and pickers that TextField does not cover. */
export function FieldBlock({ id, label, error, hint, children }) {
  const errorText = useErrorText()(error);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {errorText ? (
        <p className="flex items-start gap-1.5 text-sm text-destructive-text">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {errorText}
        </p>
      ) : (
        hint && <p className="text-sm text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

/** "Active" or "Inactive" badge. */
export function ActiveBadge({ active }) {
  const { t } = useTranslation();
  return <Badge variant={active ? 'success' : 'neutral'}>{t(active ? 'catalogue.active' : 'catalogue.inactive')}</Badge>;
}
