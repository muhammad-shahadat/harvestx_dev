import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useRevealAccountNumber } from '@/features/admin/payoutApi';
import { payoutReasonSchema, PAYOUT_REASON_MAX } from '@/features/admin/payoutSchemas';
import Field from '@/features/listings/components/FormField';
import MoneyDialogShell from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';

/**
 * "Show full number": asks for the reason (it is written to the audit log), then shows the number inside this dialog only.
 * The number lives in this component's state: closing the dialog clears it and resets the request, and React Query never
 * keeps the answer. Mount it only while a method is chosen, so every opening starts empty.
 */
export default function RevealNumberDialog({ method, onClose }) {
  const { t } = useTranslation();
  const reveal = useRevealAccountNumber();
  const [number, setNumber] = useState(null);

  function close() {
    setNumber(null);
    reveal.reset();
    onClose();
  }

  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open: true,
    schema: payoutReasonSchema,
    defaults: { reason: '' },
    fields: ['reason'],
    submit: async ({ reason }) => {
      const result = await reveal.mutateAsync({ id: method.id, reason: reason.trim() });
      setNumber(result.account_number);
    },
  });
  const { errors } = form.formState;

  if (number !== null) {
    return (
      <Dialog open onOpenChange={(next) => !next && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('adminPayouts.methods.revealedTitle')}</DialogTitle>
            <DialogDescription>{t('adminPayouts.methods.revealedText', { name: method.account_name })}</DialogDescription>
          </DialogHeader>
          <p
            className="rounded-md bg-secondary p-4 text-center text-xl font-semibold tracking-widest tabular-nums"
            data-testid="revealed-number"
            dir="ltr"
          >
            {number}
          </p>
          <Alert role="status">
            <ShieldAlert aria-hidden="true" />
            <AlertDescription>{t('adminPayouts.methods.revealedWarning')}</AlertDescription>
          </Alert>
          <DialogFooter>
            <Button className="h-11" onClick={close}>
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <MoneyDialogShell
      open
      onOpenChange={(next) => !next && close()}
      title={t('adminPayouts.methods.revealTitle')}
      description={t('adminPayouts.methods.revealText', { name: method.account_name, last4: method.account_last4 })}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('adminPayouts.methods.revealConfirm')}
    >
      <Field id="reveal-reason" label={t('adminPayouts.methods.revealReason')} error={errors.reason} hint={t('adminPayouts.methods.revealHint')}>
        <Textarea id="reveal-reason" maxLength={PAYOUT_REASON_MAX} aria-required="true" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
      </Field>
    </MoneyDialogShell>
  );
}
