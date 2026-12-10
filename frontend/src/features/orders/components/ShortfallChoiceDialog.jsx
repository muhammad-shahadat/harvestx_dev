import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useShortfallChoice } from '@/features/orders/api';

const CHOICES = ['wait', 'cancel'];

/**
 * Not enough orders came in the district by the deadline. The buyer waits longer or cancels; there is no charge either
 * way. Shown only while the server says `shortfall.can_choose`, with its `answer_by`. Cancelling ends the order, so that
 * choice is marked as such on the button.
 */
export default function ShortfallChoiceDialog({ orderId, shortfall, open, onOpenChange }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const choose = useShortfallChoice();
  const [choice, setChoice] = useState('');
  const [error, setError] = useState(null);

  function close(next) {
    if (!next) {
      setChoice('');
      setError(null);
    }
    onOpenChange(next);
  }

  function confirm() {
    if (!choice) return;
    setError(null);
    choose.mutate(
      { id: orderId, choice },
      {
        onSuccess: () => {
          toast.success(t(`orders.shortfall.done.${choice}`));
          close(false);
        },
        onError: (err) => {
          if (err.status === 409) {
            // The question closed or the order changed: the page has refetched it; say what happened.
            toast.error(errorMessage(err));
            close(false);
          } else {
            setError(errorMessage(err));
          }
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('orders.shortfall.title')}</DialogTitle>
          <DialogDescription>{t('orders.shortfall.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {shortfall?.answer_by && (
            <p className="text-sm">
              <span className="text-muted-foreground">{t('orders.shortfall.answerBy')}:</span>{' '}
              <DateTime value={shortfall.answer_by} />
            </p>
          )}
          <RadioGroup
            value={choice}
            onValueChange={setChoice}
            aria-label={t('orders.shortfall.title')}
          >
            {CHOICES.map((value) => (
              <div key={value} className="flex items-start gap-3 rounded-md border p-3">
                <RadioGroupItem value={value} id={`shortfall-${value}`} className="mt-1 size-5" />
                <Label
                  htmlFor={`shortfall-${value}`}
                  className="min-h-11 flex-col items-start gap-1"
                >
                  <span className="font-medium">
                    {t(`orders.shortfall.choices.${value}.label`)}
                  </span>
                  <span className="text-sm font-normal text-muted-foreground">
                    {t(`orders.shortfall.choices.${value}.hint`)}
                  </span>
                </Label>
              </div>
            ))}
          </RadioGroup>
          <p className="rounded-md bg-muted p-3 text-sm">{t('orders.shortfall.noCharge')}</p>
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11" onClick={() => close(false)}>
            {t('common.cancel')}
          </Button>
          <LoadingButton
            className="h-11"
            variant={choice === 'cancel' ? 'destructive' : 'default'}
            pending={choose.isPending}
            disabled={!choice}
            onClick={confirm}
          >
            {choice ? t(`orders.shortfall.confirm.${choice}`) : t('orders.shortfall.confirm.none')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
