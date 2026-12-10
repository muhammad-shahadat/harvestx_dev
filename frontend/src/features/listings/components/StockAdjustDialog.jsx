import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useAdjustStock } from '@/features/listings/api';
import { emptyStockAdjust, stockAdjustSchema, toStockBody } from '@/features/listings/schemas';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';

const FIELDS = ['delta'];

/** Add to or remove from the stock. The server takes one signed string (`-` in front for a removal) and answers 409 when stock would go below zero. */
export default function StockAdjustDialog({ open, onOpenChange, listingId, unitName, onDone }) {
  const { t } = useTranslation();
  const adjust = useAdjustStock();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(stockAdjustSchema),
    defaultValues: emptyStockAdjust,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  function handleOpenChange(next) {
    if (!next) {
      reset(emptyStockAdjust);
      adjust.reset();
    }
    onOpenChange(next);
  }

  const submit = async (values) => {
    try {
      const result = await adjust.mutateAsync({ id: listingId, ...toStockBody(values) });
      handleOpenChange(false);
      onDone?.(result);
    } catch (err) {
      const field = err?.errors?.[0]?.field === 'delta' ? 'amount' : undefined;
      if (field) setError(field, { type: 'server', message: err.errors[0].message });
      else if (!applyFieldErrors(err, setError, FIELDS)) setError('root.server', { type: 'server', message: getErrorMessage(err, t) });
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('farmerListings.stockDialog.title')}</DialogTitle>
          <DialogDescription>{t('farmerListings.stockDialog.help')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
          {errors.root?.server && <FormAlert>{errors.root.server.message}</FormAlert>}
          <Controller
            control={control}
            name="direction"
            render={({ field }) => (
              <RadioGroup value={field.value} onValueChange={field.onChange} className="grid grid-cols-2 gap-2">
                {['add', 'remove'].map((value) => (
                  <Label
                    key={value}
                    htmlFor={`stock-${value}`}
                    className="flex min-h-11 items-center gap-2 rounded-md border px-3"
                  >
                    <RadioGroupItem id={`stock-${value}`} value={value} />
                    {t(`farmerListings.stockDialog.${value}`)}
                  </Label>
                ))}
              </RadioGroup>
            )}
          />
          <TextField
            id="stock-amount"
            label={unitName ? t('farmerListings.stockDialog.amountIn', { unit: unitName }) : t('farmerListings.stockDialog.amount')}
            inputMode="decimal"
            autoComplete="off"
            error={errors.amount}
            {...register('amount')}
          />
          <TextField
            id="stock-reason"
            label={t('farmerListings.stockDialog.reason')}
            hint={t('farmerListings.stockDialog.reasonHint')}
            maxLength={200}
            autoComplete="off"
            error={errors.reason}
            {...register('reason')}
          />
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => handleOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" pending={adjust.isPending}>
              {t('farmerListings.stockDialog.save')}
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
