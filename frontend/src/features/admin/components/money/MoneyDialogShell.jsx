import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Field from '@/features/listings/components/FormField';
import Money from '@/components/common/Money';
import { MONEY_TEXT } from '@/features/admin/moneySchemas';

/**
 * The frame of every money form dialog: title, text, a server error alert, the fields (children) and the buttons.
 * `onSubmit` is the form's handleSubmit(...) result. The caller closes the dialog when the server accepts.
 */
export default function MoneyDialogShell({
  open,
  onOpenChange,
  title,
  description,
  onSubmit,
  error,
  pending,
  confirmText,
  destructive = false,
  children,
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {children}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" variant={destructive ? 'destructive' : 'default'} pending={pending}>
              {confirmText}
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A money text input (decimal keypad on a phone). `register` is the react-hook-form field. */
export function AmountField({ id, label, error, hint, register, disabled }) {
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        className="h-11"
        disabled={disabled}
        aria-required="true"
        aria-invalid={error ? true : undefined}
        {...register}
      />
    </Field>
  );
}

/** The "this lowers what the farmer is owed" checkbox. */
export function AffectsValueField({ id, checked, onChange }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-3">
      <Checkbox id={id} checked={checked} onCheckedChange={(value) => onChange(value === true)} className="mt-1" />
      <div className="space-y-1">
        <Label htmlFor={id}>{t('adminMoney.affects.label')}</Label>
        <p className="text-sm text-muted-foreground">{t('adminMoney.affects.help')}</p>
      </div>
    </div>
  );
}

/** "You are about to refund ৳500.00": the amount as typed, shown only when it is valid money text. Never computed. */
export function AmountSummary({ text, value }) {
  if (!value || !MONEY_TEXT.test(value.trim())) return null;
  return (
    <p className="rounded-md bg-secondary p-3 text-sm font-medium" role="status">
      {text} <Money value={value.trim()} size="md" className="font-semibold" />
    </p>
  );
}
