import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { CreditCard, Lock, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import Money from '@/components/common/Money';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useCompleteGatewaySession } from '@/features/checkout/api';
import { readPaymentSession } from '@/features/checkout/paymentFlow';

const METHODS = [
  { value: 'wallet', icon: Smartphone },
  { value: 'card', icon: CreditCard },
];

/**
 * /payments/fake/:merchantRef: the gateway's page. The amount and the order number come from the entry the checkout
 * saved in this tab; when it is missing (another tab or device) those two lines are left out and everything else
 * works. Pay sends `success`, Cancel sends `cancelled`; both buttons are off while a request runs. Then the buyer goes
 * to the result page, which asks the server what really happened.
 */
export default function FakePaymentPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const navigate = useNavigate();
  const { merchantRef } = useParams();
  const complete = useCompleteGatewaySession();
  const [method, setMethod] = useState('wallet');
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const saved = readPaymentSession(merchantRef);
  const busy = complete.isPending || done;

  function finish(outcome) {
    if (busy) return;
    setError(null);
    complete.mutate(
      { merchantRef, outcome },
      {
        onSuccess: () => {
          setDone(true);
          if (saved?.order_id) {
            navigate(
              `/payments/result?order=${encodeURIComponent(saved.order_id)}&ref=${encodeURIComponent(merchantRef)}`,
              { replace: true },
            );
          } else {
            toast.info(t('payGateway.checking'));
            navigate('/orders', { replace: true });
          }
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  }

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="flex items-center gap-2 text-xl">
          <Lock className="size-5 text-primary" aria-hidden="true" />
          {t('payGateway.title')}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t('payGateway.subtitle')}</p>
      </CardHeader>
      <CardContent className="space-y-6">
        {(saved?.amount || saved?.order_number) && (
          <dl className="divide-y rounded-lg border bg-muted/50 px-4">
            {saved.order_number && (
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-sm text-muted-foreground">{t('payGateway.order')}</dt>
                <dd className="font-medium">{saved.order_number}</dd>
              </div>
            )}
            {saved.amount && (
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-sm text-muted-foreground">{t('payGateway.amount')}</dt>
                <dd>
                  <Money value={saved.amount} size="lg" />
                </dd>
              </div>
            )}
          </dl>
        )}

        <fieldset className="space-y-3" disabled={busy}>
          <legend className="text-sm font-medium">{t('payGateway.method')}</legend>
          <RadioGroup value={method} onValueChange={setMethod} className="gap-3">
            {METHODS.map(({ value, icon: Icon }) => (
              <Label
                key={value}
                htmlFor={`pay-method-${value}`}
                className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border px-4 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-secondary"
              >
                <RadioGroupItem id={`pay-method-${value}`} value={value} />
                <Icon className="size-5" aria-hidden="true" />
                <span>{t(`payGateway.methods.${value}`)}</span>
              </Label>
            ))}
          </RadioGroup>
        </fieldset>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-3">
          <LoadingButton
            type="button"
            className="h-11 w-full"
            pending={busy && complete.variables?.outcome === 'success'}
            disabled={busy}
            onClick={() => finish('success')}
          >
            {t('payGateway.payNow')}
          </LoadingButton>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full"
            disabled={busy}
            onClick={() => finish('cancelled')}
          >
            {t('payGateway.cancel')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
