import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AlertTriangle, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import Money from '@/components/common/Money';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useStartPayment } from '@/features/checkout/api';
import {
  BUYER_POLICY_KINDS,
  buyerPolicyVersions,
  followRedirect,
  paymentSessionEntry,
  savePaymentSession,
} from '@/features/checkout/paymentFlow';
import PolicyVersions from '@/features/orders/components/PolicyVersions';
import { useOrderPolicies } from '@/features/orders/api';
import { useLang } from '@/hooks/useLang';
import { SCREEN, errorScreen } from '@/lib/errors';
import { formatMoney } from '@/lib/format';

/**
 * Pays the difference after the buyer agreed to the extra quantity. The checkout page cannot do it (its read says the
 * order is already paid), so this does what it does: the same POST /orders/:id/payments with the order's snapshot
 * version and the two policy versions the buyer ticked, never an amount. The amount shown is the adjustment's
 * `extra_charge`; the server charges what the order still owes and an open attempt is resumed by the same call.
 */
export default function PayDifferenceDialog({ order, adjustment, open, onOpenChange }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const errorMessage = useErrorMessage();
  const policiesQuery = useOrderPolicies(order.id, open);
  const start = useStartPayment();
  const [ackedKey, setAckedKey] = useState(null);
  const [gatewayDown, setGatewayDown] = useState(false);
  const [rereadNotice, setRereadNotice] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  const versions = buyerPolicyVersions(policiesQuery.data);
  // A tick belongs to the exact versions shown: a new version or a new snapshot needs a new tick.
  const ackKey = versions ? `${order.snapshot_version}:${JSON.stringify(versions)}` : null;
  const acknowledged = ackKey !== null && ackedKey === ackKey;
  const busy = start.isPending || redirecting;

  function close(next) {
    if (busy) return;
    if (!next) {
      setAckedKey(null);
      setRereadNotice(false);
      setGatewayDown(false);
    }
    onOpenChange(next);
  }

  function pay() {
    if (!acknowledged || !versions || busy) return;
    setRereadNotice(false);
    start.mutate(
      { orderId: order.id, snapshotVersion: order.snapshot_version, policyVersions: versions },
      {
        onSuccess: ({ payment, redirect_url: redirectUrl }) => {
          savePaymentSession(
            paymentSessionEntry(payment, { order_id: order.id, order_number: order.order_number }),
          );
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
            setAckedKey(null);
            setRereadNotice(true);
            policiesQuery.refetch();
            return;
          }
          toast.error(errorMessage(err));
          if (screen !== SCREEN.RATE_LIMITED) close(false);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('fulfilment.difference.title')}</DialogTitle>
          <DialogDescription>{t('fulfilment.difference.description')}</DialogDescription>
        </DialogHeader>
        {adjustment?.extra_charge && (
          <p className="text-2xl font-semibold">
            <Money value={adjustment.extra_charge} />
          </p>
        )}
        {gatewayDown && (
          <Alert variant="destructive">
            <AlertTriangle aria-hidden="true" />
            <AlertDescription>{t('checkout.gatewayDown')}</AlertDescription>
          </Alert>
        )}
        {rereadNotice && (
          <Alert variant="destructive">
            <AlertTriangle aria-hidden="true" />
            <AlertDescription>{t('errors.POLICY_VERSION_MISMATCH')}</AlertDescription>
          </Alert>
        )}
        <PolicyVersions policies={policiesQuery.data} kinds={BUYER_POLICY_KINDS} />
        {versions ? (
          <div className="flex items-start gap-3">
            <Checkbox
              id="difference-policies-ack"
              checked={acknowledged}
              disabled={busy}
              onCheckedChange={(checked) => setAckedKey(checked === true ? ackKey : null)}
              className="mt-1 size-5"
            />
            <Label htmlFor="difference-policies-ack" className="min-h-11 leading-relaxed">
              {t('checkout.policies.ack')}
            </Label>
          </div>
        ) : (
          !policiesQuery.isPending && (
            <p className="text-sm text-muted-foreground">{t('checkout.policies.unavailable')}</p>
          )
        )}
        <LoadingButton
          type="button"
          className="h-11 w-full"
          pending={busy}
          disabled={!acknowledged || !versions || gatewayDown}
          onClick={pay}
        >
          {!busy && <Lock className="size-4" aria-hidden="true" />}
          {adjustment?.extra_charge
            ? t('checkout.pay', { amount: formatMoney(adjustment.extra_charge, lang) })
            : t('fulfilment.difference.payShort')}
        </LoadingButton>
        <p className="text-sm text-muted-foreground">{t('fulfilment.difference.hint')}</p>
      </DialogContent>
    </Dialog>
  );
}
