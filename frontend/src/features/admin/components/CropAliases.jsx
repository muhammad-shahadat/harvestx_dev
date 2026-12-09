import { useState } from 'react';
import { X } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAddCropAlias, useRemoveCropAlias } from '@/features/admin/catalogueApi';
import { aliasSchema } from '@/features/admin/catalogueSchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import { applyFieldErrors } from '@/lib/errors';

/** Other names buyers search a crop by, as removable chips, and a small form to add one. */
export default function CropAliases({ crop }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const add = useAddCropAlias();
  const remove = useRemoveCropAlias();
  const [formError, setFormError] = useState(null);
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    control,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(aliasSchema), defaultValues: { alias: '', lang: 'bn' } });

  const lang = useWatch({ control, name: 'lang' });

  function submit(values) {
    setFormError(null);
    add.mutate(
      { id: crop.id, ...values },
      {
        onSuccess: () => {
          reset({ alias: '', lang: values.lang });
          toast.success(t('catalogue.crops.aliasAdded'));
        },
        onError: (err) => {
          if (err.status === 422 && applyFieldErrors(err, setError, ['alias', 'lang'])) return;
          setFormError(errorMessage(err));
        },
      },
    );
  }

  return (
    <section className="space-y-3 border-t pt-4" aria-label={t('catalogue.crops.aliases')}>
      <h3 className="font-semibold">{t('catalogue.crops.aliases')}</h3>
      <p className="text-sm text-muted-foreground">{t('catalogue.crops.aliasesHelp')}</p>
      {crop.aliases.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('catalogue.crops.noAliases')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {crop.aliases.map((alias) => (
            <li key={alias.id}>
              <Badge variant="neutral" className="gap-1 ps-3">
                {alias.alias}
                <span className="text-xs text-muted-foreground">{alias.lang}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={t('catalogue.crops.removeAlias', { alias: alias.alias })}
                  disabled={remove.isPending}
                  onClick={() =>
                    remove.mutate(
                      { id: crop.id, aliasId: alias.id },
                      { onError: (err) => toast.error(errorMessage(err)) },
                    )
                  }
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={handleSubmit(submit)} noValidate className="space-y-3">
        <TextField id="alias-text" label={t('catalogue.crops.alias')} error={errors.alias} {...register('alias')} />
        <div className="space-y-2">
          <Label htmlFor="alias-lang">{t('catalogue.crops.aliasLang')}</Label>
          <Select value={lang} onValueChange={(value) => setValue('lang', value)}>
            <SelectTrigger id="alias-lang" className="h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="bn">{t('common.bangla')}</SelectItem>
              <SelectItem value="en">{t('common.english')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {(formError || errors.root?.server) && (
          <p className="text-sm text-destructive-text" role="alert">
            {formError ?? errors.root.server.message}
          </p>
        )}
        <LoadingButton type="submit" variant="outline" className="h-11" pending={add.isPending}>
          {t('catalogue.crops.addAlias')}
        </LoadingButton>
      </form>
    </section>
  );
}
