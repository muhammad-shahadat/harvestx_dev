import { useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, CircleAlert, Clock, Loader2, RotateCcw, XCircle } from 'lucide-react';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useOrderPayments, useVerifyPayment } from '@/features/checkout/api';
import {
  RESULT_VIEW,
  clearPaymentSession,
  followRedirect,
  isFinalView,
  resultView,
} from '@/features/checkout/paymentFlow';
import { isApiError } from '@/lib/errors';

const LOOK = {
  [RESULT_VIEW.PAID]: { icon: CheckCircle2, tone: 'text-success' },
  [RESULT_VIEW.PENDING]: { icon: Clock, tone: 'text-info' },
  [RESULT_VIEW.CLOSED]: { icon: XCircle, tone: 'text-destructive-text' },
  [RESULT_VIEW.LATE]: { icon: CircleAlert, tone: 'text-warning' },
  [RESULT_VIEW.REFUNDED]: { icon: RotateCcw, tone: 'text-info' },
  mismatch: { icon: CircleAlert, tone: 'text-warning' },
};

/** One result: icon, headline, a line of help and the buttons that fit it. */
function ResultCard({ view, order, children }) {
  const { t } = useTranslation();
  const { icon: Icon, tone } = LOOK[view];
  return (
    <Card>
      <CardContent className="space-y-6 py-8 text-center">
        <Icon className={`mx-auto size-14 ${tone}`} aria-hidden="true" />
        <div className="space-y-2">
          <h2 className="text-xl font-semibold">{t(`payResult.${view}.title`)}</h2>
          <p className="text-muted-foreground">
            {t(`payResult.${view}.text`, { number: order?.order_number ?? '' })}
          </p>
        </div>
        <div className="mx-auto flex max-w-xs flex-col gap-3">{children}</div>
      </CardContent>
    </Card>
  );
}

function SupportLink({ orderId }) {
  const { t } = useTranslation();
  return (
    <Button asChild variant="outline" className="h-11 w-full">
      <Link to={`/support/new?order=${orderId}`}>{t('support.getHelp')}</Link>
    </Button>
  );
}

function OrderLink({ orderId, variant = 'default' }) {
  const { t } = useTranslation();
  return (
    <Button asChild variant={variant} className="h-11 w-full">
      <Link to={`/orders/${orderId}`}>{t('payResult.viewOrder')}</Link>
    </Button>
  );
}

/**
 * /payments/result?order=&ref=: where the buyer lands after the gateway page. It finds the attempt with this reference
 * among the order's payments, asks the server once what happened, and shows the answer. Success is read from the
 * order's payment status. The saved checkout entry is removed once a final answer is on screen.
 */
export default function PaymentResultPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const orderId = params.get('order');
  const ref = params.get('ref');

  const payments = useOrderPayments(orderId, Boolean(orderId && ref));
  const verify = useVerifyPayment();
  const { mutate: verifyPayment } = verify;
  const asked = useRef(false);
  const payment = payments.data?.items?.find((item) => item.merchant_ref === ref);

  // Once only: a reload or a second render never asks again by itself. "Check again" is the buyer's own click.
  useEffect(() => {
    if (payment && !asked.current) {
      asked.current = true;
      verifyPayment(payment.id);
    }
  }, [payment, verifyPayment]);

  const mismatch = isApiError(verify.error) && verify.error.code === 'PAYMENT_MISMATCH';
  const view = verify.data ? resultView(verify.data) : null;
  const settled = mismatch || (view !== null && isFinalView(view));

  useEffect(() => {
    if (settled && ref) clearPaymentSession(ref);
  }, [settled, ref]);

  if (!orderId || !ref) return <NotFoundState />;

  const header = <PageHeader title={t('payResult.title')} backTo={`/orders/${orderId}`} />;

  if (payments.isError) {
    if (isApiError(payments.error) && payments.error.status === 404) return <NotFoundState />;
    return <ErrorState error={payments.error} onRetry={payments.refetch} />;
  }

  if (!payments.isPending && !payment) {
    return (
      <div className="mx-auto max-w-lg space-y-6">
        {header}
        <Card>
          <CardContent className="space-y-6 py-8 text-center">
            <CircleAlert className="mx-auto size-14 text-warning" aria-hidden="true" />
            <p className="text-muted-foreground">{t('payResult.notFound')}</p>
            <div className="mx-auto max-w-xs">
              <OrderLink orderId={orderId} />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  let body;
  if (mismatch) {
    body = (
      <ResultCard view="mismatch">
        <OrderLink orderId={orderId} />
        <SupportLink orderId={orderId} />
      </ResultCard>
    );
  } else if (verify.isError) {
    body = <ErrorState error={verify.error} onRetry={() => verifyPayment(payment.id)} />;
  } else if (!verify.data) {
    body = (
      <Card>
        <CardContent
          className="flex flex-col items-center gap-3 py-12 text-center"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="size-10 animate-spin text-primary" aria-hidden="true" />
          <p className="text-muted-foreground">{t('payResult.checking')}</p>
        </CardContent>
      </Card>
    );
  } else {
    const { order, redirect_url: redirectUrl } = verify.data;
    body = (
      <ResultCard view={view} order={order}>
        {view === RESULT_VIEW.PAID && <OrderLink orderId={orderId} />}
        {view === RESULT_VIEW.PENDING && (
          <>
            <LoadingButton
              type="button"
              className="h-11 w-full"
              pending={verify.isPending}
              onClick={() => verifyPayment(payment.id)}
            >
              {t('payResult.checkAgain')}
            </LoadingButton>
            {redirectUrl && (
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full"
                onClick={() => followRedirect(redirectUrl, { navigate })}
              >
                {t('checkout.continue')}
              </Button>
            )}
            <OrderLink orderId={orderId} variant="ghost" />
          </>
        )}
        {view === RESULT_VIEW.CLOSED && (
          <>
            <Button asChild className="h-11 w-full">
              <Link to={`/orders/${orderId}/checkout`}>{t('payResult.tryAgain')}</Link>
            </Button>
            <OrderLink orderId={orderId} variant="ghost" />
          </>
        )}
        {(view === RESULT_VIEW.LATE || view === RESULT_VIEW.REFUNDED) && (
          <OrderLink orderId={orderId} />
        )}
        {view === RESULT_VIEW.LATE && <SupportLink orderId={orderId} />}
      </ResultCard>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      {header}
      {body}
    </div>
  );
}
