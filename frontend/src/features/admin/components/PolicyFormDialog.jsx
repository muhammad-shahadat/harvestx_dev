import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { usePublishPolicy } from '@/features/admin/catalogueApi';
import { policySchema } from '@/features/admin/catalogueSchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useErrorText } from '@/features/auth/useErrorText';
import { applyFieldErrors } from '@/lib/errors';

/** One text per language, side by side (stacked on a phone), with a preview of what people will read. Needs both. */
export default function PolicyFormDialog({ kind, current, onClose }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const publish = usePublishPolicy();
  const [preview, setPreview] = useState(false);
  const [formError, setFormError] = useState(null);
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(policySchema),
    defaultValues: { kind, body_bn: current?.body_bn ?? '', body_en: current?.body_en ?? '' },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const [bodyBn, bodyEn] = useWatch({ control, name: ['body_bn', 'body_en'] });
  const texts = { body_bn: bodyBn, body_en: bodyEn };

  function submit(values) {
    setFormError(null);
    publish.mutate(values, {
      onSuccess: () => {
        toast.success(t('catalogue.policies.published'));
        onClose();
      },
      onError: (err) => {
        if (err.status === 422 && applyFieldErrors(err, setError, ['kind', 'body_bn', 'body_en'])) return;
        setFormError(errorMessage(err));
      },
    });
  }

  const fields = [
    ['body_bn', t('common.bangla')],
    ['body_en', t('common.english')],
  ];
  const alert = formError ?? errors.root?.server?.message;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t('catalogue.policies.newVersionTitle', { kind: t(`catalogue.policies.kinds.${kind}`) })}</DialogTitle>
          <DialogDescription>{t('catalogue.policies.newVersionText')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {fields.map(([name, label]) => (
              <div key={name} className="min-w-0 space-y-2">
                <Label htmlFor={`policy-${name}`}>{label}</Label>
                {preview ? (
                  <div className="min-h-48 whitespace-pre-wrap break-words rounded-md border bg-muted p-3 text-sm" lang={name === 'body_bn' ? 'bn' : 'en'}>
                    {texts[name]}
                  </div>
                ) : (
                  <Textarea
                    id={`policy-${name}`}
                    rows={12}
                    maxLength={20000}
                    aria-invalid={errors[name] ? true : undefined}
                    {...register(name)}
                  />
                )}
                {errors[name] && <p className="text-sm text-destructive-text">{errorText(errors[name])}</p>}
              </div>
            ))}
          </div>
          {alert && (
            <Alert variant="destructive">
              <AlertDescription>{alert}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="h-11" aria-pressed={preview} onClick={() => setPreview(!preview)}>
              {t(preview ? 'catalogue.policies.edit' : 'catalogue.policies.preview')}
            </Button>
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" pending={publish.isPending}>
              {t('catalogue.policies.publish')}
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
