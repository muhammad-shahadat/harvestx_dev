import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import SettingValue from '@/features/admin/components/SettingValue';
import { FieldBlock } from '@/features/admin/components/CrudFields';
import { useChangeSetting } from '@/features/admin/catalogueApi';
import { IMAGE_TYPES, SETTING_RULES, settingChangeSchema, settingFormFor, settingValueFromForm } from '@/features/admin/settingRules';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import { applyFieldErrors } from '@/lib/errors';

/** "Change" for one setting: the new value and a reason (both required, except that an empty value means "none" where allowed). */
export default function SettingChangeDialog({ setting, onClose }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const change = useChangeSetting();
  const [formError, setFormError] = useState(null);
  const rule = SETTING_RULES[setting.key];
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(settingChangeSchema(setting.key)),
    defaultValues: settingFormFor(setting.key, setting.value),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const mode = useWatch({ control, name: 'mode' });

  function submit(values) {
    setFormError(null);
    change.mutate(
      { key: setting.key, value: settingValueFromForm(setting.key, values), reason: values.reason },
      {
        onSuccess: () => {
          toast.success(t('catalogue.settings.changed'));
          onClose();
        },
        onError: (err) => {
          if (err.status === 422 && applyFieldErrors(err, setError, ['value', 'reason'])) return;
          setFormError(errorMessage(err));
        },
      },
    );
  }

  const alert = formError ?? errors.root?.server?.message;
  const label = t(`catalogue.settings.keys.${setting.key}`, { defaultValue: setting.key });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('catalogue.settings.changeTitle', { name: label })}</DialogTitle>
          <DialogDescription>
            {t('catalogue.settings.current')}: <SettingValue value={setting.value} />. {t('catalogue.settings.laterOrders')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
          {rule?.type === 'charge' && (
            <>
              <FieldBlock id="setting-mode" label={t('catalogue.settings.mode')}>
                <Controller
                  control={control}
                  name="mode"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="setting-mode" className="h-11 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="flat">{t('catalogue.settings.modeFlat')}</SelectItem>
                        <SelectItem value="percent">{t('catalogue.settings.modePercent')}</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </FieldBlock>
              {mode === 'flat' ? (
                <TextField id="setting-amount" inputMode="decimal" label={t('catalogue.settings.amount')} hint={t('catalogue.settings.amountHint')} error={errors.amount} {...register('amount')} />
              ) : (
                <TextField id="setting-rate" inputMode="decimal" label={t('catalogue.settings.rate')} hint={t('catalogue.settings.rateHint')} error={errors.rate} {...register('rate')} />
              )}
            </>
          )}
          {rule?.type === 'types' && (
            <FieldBlock id="setting-types" label={t('catalogue.settings.types')} error={errors.types}>
              <Controller
                control={control}
                name="types"
                render={({ field }) => (
                  <div className="space-y-2">
                    {IMAGE_TYPES.map((type) => (
                      <div key={type} className="flex min-h-11 items-center gap-3">
                        <Checkbox
                          id={`type-${type}`}
                          checked={field.value.includes(type)}
                          onCheckedChange={(checked) =>
                            field.onChange(checked ? [...field.value, type] : field.value.filter((item) => item !== type))
                          }
                        />
                        <Label htmlFor={`type-${type}`}>{type}</Label>
                      </div>
                    ))}
                  </div>
                )}
              />
            </FieldBlock>
          )}
          {rule && (rule.type === 'number') && (
            <TextField
              id="setting-value"
              inputMode="decimal"
              label={t('catalogue.settings.newValue')}
              hint={rule.nullable ? t('catalogue.settings.nullableHint') : t('catalogue.settings.rangeHint', { min: rule.min, max: rule.max })}
              error={errors.value}
              {...register('value')}
            />
          )}
          <div className="space-y-2">
            <Label htmlFor="setting-reason">{t('common.reason')}</Label>
            <Textarea id="setting-reason" maxLength={500} aria-required="true" aria-invalid={errors.reason ? true : undefined} {...register('reason')} />
            {errors.reason && <p className="text-sm text-destructive-text">{t(errors.reason.message, { defaultValue: errors.reason.message })}</p>}
          </div>
          {alert && (
            <Alert variant="destructive">
              <AlertDescription>{alert}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" pending={change.isPending}>
              {t('catalogue.settings.change')}
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
