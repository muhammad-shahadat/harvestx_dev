import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Lock } from 'lucide-react';
import { toast } from 'sonner';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import DateTime from '@/components/common/DateTime';
import KeyValueList from '@/components/common/KeyValueList';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useStartPayment } from '@/features/checkout/api';
import CheckoutBreakdown from '@/features/checkout/components/CheckoutBreakdown';
import {
  BUYER_POLICY_KINDS,
  buyerPolicyVersions,
  followRedirect,
  paymentSessionEntry,
  savePaymentSession,
} from '@/features/checkout/paymentFlow';
import { useOrderCheckout, useOrderPolicies } from '@/features/orders/api';
import PolicyVersions from '@/features/orders/components/PolicyVersions';
import { useLang } from '@/hooks/useLang';
import { SCREEN, errorScreen, isApiError } from '@/lib/errors';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';

const hasValue = (v) => v !== null && v !== undefined && v !== '';

/** Why the buyer cannot pay yet, in words: one line per reason code (the server's message is the fallback). */
function BlockedReasons({ reasons }) {
  const { t } = useTranslation();
  return (
    <Alert>
      <AlertTriangle aria-hidden="true" />
      <AlertTitle>{t('checkout.blocked.title')}</AlertTitle>
      <AlertDescription>
        <ul className="list-disc space-y-1 ps-5">
          {reasons.map((reason) => (
            <li key={reason.code}>
              {t(`checkout.blocked.${reason.code}`, { defaultValue: reason.message })}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function DeliveryCard({ checkout }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { delivery } = checkout;
  const address = delivery?.address ?? {};
  const place = [
    lang === 'en' ? address.upazila_name_en : address.upazila_name_bn,
    lang === 'en' ? address.district_name_en : address.district_name_bn,
  ]
    .filter(Boolean)
    .join(', ');
  const windowText = [delivery?.delivery_window_start, delivery?.delivery_window_end]
    .filter(Boolean)
    .map((value) => formatDateTime(value, lang))
    .join(' – ');
  const rows = [
    {
      label: t('orders.detail.deliveryDate'),
      value: hasValue(delivery?.requested_delivery_date)
        ? formatDate(delivery.requested_delivery_date, lang)
        : null,
    },
    { label: t('orders.detail.place'), value: place },
    { label: t('orders.detail.addressLine'), value: address.address_line },
    {
      label: t('orders.detail.deliveryWindow'),
      value: windowText || (
        <span className="text-muted-foreground">{t('orders.detail.notPlanned')}</span>
      ),
    },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.detail.delivery')}</CardTitle>
      </CardHeader>
      <CardContent>
        <KeyValueList items={rows} />
      </CardContent>
    </Card>
  );
}

/**
 * /orders/:id/checkout: what the buyer pays and the button to pay it. The numbers are the server's; the request sends
 * the snapshot version and the policy versions the buyer ticked, never an amount. While `enabled` is false the reasons
 * are listed and there is no pay button. An open attempt is resumed by the same call ("Continue payment").
 */
export default function CheckoutPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const navigate = useNavigate();
  const { id } = useParams();

  const checkoutQuery = useOrderCheckout(id, true);
  const policiesQuery = useOrderPolicies(id, true);
  const start = useStartPayment();
  // The ticked box belongs to the exact versions the buyer was shown: a new version needs a new tick.
  const [ackedKey, setAckedKey] = useState(null);
  const [gatewayDown, setGatewayDown] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [rereadNotice, setRereadNotice] = useState(false);

  if (checkoutQuery.isPending || policiesQuery.isPending) return <PageSkeleton />;
  const failed = checkoutQuery.isError ? checkoutQuery : policiesQuery.isError ? policiesQuery : null;
  if (failed) {
    if (isApiError(failed.error) && failed.error.status === 404) return <NotFoundState />;
    return (
      <ErrorState
        error={failed.error}
        onRetry={() => {
          checkoutQuery.refetch();
          policiesQuery.refetch();
        }}
      />
    );
  }

  const checkout = checkoutQuery.data;
  const policies = policiesQuery.data;
  const versions = buyerPolicyVersions(policies);
  const ackKey = versions ? `${checkout.snapshot_version}:${JSON.stringify(versions)}` : null;
  const acknowledged = ackKey !== null && ackedKey === ackKey;
  const canPay = checkout.enabled && !gatewayDown && hasValue(checkout.total_payable);
  const resuming = checkout.payment_in_progress;
  const busy = start.isPending || redirecting;

  function pay() {
    if (!canPay || !acknowledged || !versions || busy) return;
    setRereadNotice(false);
    start.mutate(
      { orderId: id, snapshotVersion: checkout.snapshot_version, policyVersions: versions },
      {
        onSuccess: ({ payment, redirect_url: redirectUrl }) => {
          // A 200 that resumed an open attempt is handled exactly like a new one.
          savePaymentSession(paymentSessionEntry(payment, checkout));
          setRedirecting(true);
          followRedirect(redirectUrl, { navigate });
        },
        onError: (err) => {
          const screen = errorScreen(err);
          if (screen === SCREEN.PAYMENT_UNAVAILABLE) {
            setGatewayDown(true);
            return;
          }
          if (screen === SCREEN.REREAD_POLICIES) {
            // The texts changed: show the new ones and ask for a new tick.
            setAckedKey(null);
            setRereadNotice(true);
            policiesQuery.refetch();
            checkoutQuery.refetch();
            return;
          }
          if (screen === SCREEN.RESUME_CHECKOUT || screen === SCREEN.CONFLICT_REFETCH) {
            checkoutQuery.refetch();
          }
          toast.error(errorMessage(err));
        },
      },
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={t('checkout.title', { number: checkout.order_number })}
        subtitle={t('checkout.subtitle')}
        backTo={`/orders/${id}`}
      />

      {!checkout.enabled && (
        <BlockedReasons reasons={checkout.blocked_reasons} />
      )}
      {checkout.enabled && resuming && (
        <Alert>
          <AlertTriangle aria-hidden="true" />
          <AlertDescription>{t('checkout.inProgress')}</AlertDescription>
        </Alert>
      )}
      {gatewayDown && (
        <Alert variant="destructive">
          <AlertTriangle aria-hidden="true" />
          <AlertDescription>{t('checkout.gatewayDown')}</AlertDescription>
        </Alert>
      )}

      <CheckoutBreakdown checkout={checkout} />
      <DeliveryCard checkout={checkout} />

      {checkout.payment_deadline_at && checkout.enabled && (
        <p className="text-sm text-muted-foreground">
          {t('checkout.payBy')} <DateTime value={checkout.payment_deadline_at} />
        </p>
      )}

      {canPay && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('checkout.policies.title')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <PolicyVersions policies={policies} kinds={BUYER_POLICY_KINDS} />
            {rereadNotice && (
              <Alert variant="destructive">
                <AlertTriangle aria-hidden="true" />
                <AlertDescription>{t('errors.POLICY_VERSION_MISMATCH')}</AlertDescription>
              </Alert>
            )}
            {versions ? (
              <div className="flex items-start gap-3">
                <Checkbox
                  id="checkout-policies-ack"
                  checked={acknowledged}
                  disabled={busy}
                  onCheckedChange={(checked) => setAckedKey(checked === true ? ackKey : null)}
                  className="mt-1 size-5"
                />
                <Label htmlFor="checkout-policies-ack" className="min-h-11 leading-relaxed">
                  {t('checkout.policies.ack')}
                </Label>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('checkout.policies.unavailable')}</p>
            )}
            <LoadingButton
              type="button"
              className="h-11 w-full"
              pending={busy}
              disabled={!acknowledged || !versions}
              onClick={pay}
            >
              {!busy && <Lock className="size-4" aria-hidden="true" />}
              {resuming
                ? t('checkout.continue')
                : t('checkout.pay', { amount: formatMoney(checkout.total_payable, lang) })}
            </LoadingButton>
            <p className="text-sm text-muted-foreground">{t('checkout.payHint')}</p>
          </CardContent>
        </Card>
      )}

      {!canPay && (
        <Button asChild variant="outline" className="h-11 w-full">
          <Link to={`/orders/${id}`}>{t('checkout.backToOrder')}</Link>
        </Button>
      )}
    </div>
  );
}
