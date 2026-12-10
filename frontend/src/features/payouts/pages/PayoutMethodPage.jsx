import { Link } from 'react-router';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { usePayoutMethod, useSubmitPayoutMethod } from '@/features/payouts/api';
import PayoutMethodForm from '@/features/payouts/components/PayoutMethodForm';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** /farmer/payout-method: the current method (last 4 digits only) and a form for a new one. */
export default function PayoutMethodPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const method = usePayoutMethod();
  const submit = useSubmitPayoutMethod();

  if (method.isPending) return <PageSkeleton />;
  if (method.isError) return <ErrorState error={method.error} onRetry={method.refetch} />;

  const current = method.data;
  const items = current
    ? [
        { label: t('payouts.method.kind'), value: t(`payouts.method.kinds.${current.kind}`, { defaultValue: current.kind }) },
        { label: t('payouts.method.provider'), value: current.provider },
        { label: t('payouts.method.accountName'), value: current.account_name },
        {
          label: t('payouts.method.accountNumber'),
          value: <span dir="ltr">{t('payouts.method.masked', { last4: toLocaleDigits(current.account_last4, lang) })}</span>,
        },
        current.branch ? { label: t('payouts.method.branch'), value: current.branch } : null,
        current.routing_number ? { label: t('payouts.method.routing'), value: toLocaleDigits(current.routing_number, lang) } : null,
        current.verified_at ? { label: t('payouts.method.verifiedAt'), value: <DateTime value={current.verified_at} /> } : null,
      ].filter(Boolean)
    : [];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={t('payouts.method.title')}
        subtitle={t('payouts.method.subtitle')}
        actions={
          <Button asChild variant="outline" className="h-11">
            <Link to="/farmer/payouts">{t('nav.payouts')}</Link>
          </Button>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
            {t('payouts.method.current')}
            {current && <StatusBadge kind="payoutMethod" value={current.status} />}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {current ? (
            <>
              <KeyValueList items={items} />
              <p className="text-sm text-muted-foreground">{t(`payouts.method.statusHelp.${current.status}`, { defaultValue: '' })}</p>
            </>
          ) : (
            <p className="text-muted-foreground">{t('payouts.method.none')}</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{current ? t('payouts.method.newTitle') : t('payouts.method.addTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {current && (
            <Alert>
              <Info className="size-5" aria-hidden="true" />
              <AlertDescription>{t('payouts.method.replaceNote')}</AlertDescription>
            </Alert>
          )}
          <PayoutMethodForm
            pending={submit.isPending}
            onSubmit={async (body) => {
              await submit.mutateAsync(body);
              toast.success(t('payouts.method.saved'));
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
