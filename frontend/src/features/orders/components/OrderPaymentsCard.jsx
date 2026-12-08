import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import Money from '@/components/common/Money';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import {
  useOpenInvoice,
  useOrderInvoices,
  useOrderPayments,
  useOrderRefunds,
} from '@/features/orders/api';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** One titled block of the card: a heading, then its rows or the line saying there are none. */
function Block({ title, query, empty, children }) {
  const items = query.data?.items ?? [];
  let body;
  if (query.isPending) {
    body = <Skeleton className="h-16 w-full" />;
  } else if (query.isError) {
    body = <ErrorState error={query.error} onRetry={query.refetch} />;
  } else if (items.length === 0) {
    body = <p className="text-sm text-muted-foreground">{empty}</p>;
  } else {
    body = <ul className="divide-y rounded-md border">{children(items)}</ul>;
  }
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {body}
    </section>
  );
}

function PaymentRow({ payment }) {
  const { t } = useTranslation();
  const lang = useLang();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 p-3">
      <div className="space-y-1">
        <p className="font-medium">
          {t('orders.payments.attempt', { n: toLocaleDigits(payment.attempt_no, lang) })}
        </p>
        <p className="text-sm text-muted-foreground">
          <DateTime value={payment.initiated_at} />
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {payment.is_late && <Badge variant="warning">{t('orders.payments.late')}</Badge>}
        <StatusBadge kind="paymentTxn" value={payment.status} />
        <Money value={payment.amount} />
      </div>
    </li>
  );
}

function InvoiceRow({ invoice, open }) {
  const { t } = useTranslation();
  const opening = open.isPending && open.variables === invoice.id;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 p-3">
      <div className="space-y-1">
        <p className="font-medium">
          {t(`orders.payments.kind.${invoice.kind}`, { defaultValue: invoice.kind })}{' '}
          <span className="font-normal text-muted-foreground">{invoice.document_number}</span>
        </p>
        <p className="text-sm text-muted-foreground">
          <DateTime value={invoice.issued_at} />
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Money value={invoice.amounts?.amount_paid} />
        <LoadingButton
          type="button"
          variant="outline"
          className="h-11"
          pending={opening}
          disabled={open.isPending}
          onClick={() => open.mutate(invoice.id)}
        >
          <Download className="size-4" aria-hidden="true" />
          {t('orders.payments.open')}
        </LoadingButton>
      </div>
    </li>
  );
}

function RefundRow({ refund }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 p-3">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          <DateTime value={refund.created_at} />
        </p>
        {refund.reason && <p className="text-sm">{refund.reason}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge kind="refund" value={refund.status} />
        <Money value={refund.amount} />
      </div>
    </li>
  );
}

/**
 * The buyer's payment record for one order: the attempts (newest first, as the server sends them), the invoices and
 * receipts with an "Open" button, and the refunds. Only the order's buyer may read these; the page does not mount
 * this card for anyone else.
 */
export default function OrderPaymentsCard({ orderId }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const payments = useOrderPayments(orderId);
  const invoices = useOrderInvoices(orderId);
  const refunds = useOrderRefunds(orderId);
  const open = useOpenInvoice();

  // The invoice HTML is opened by the browser in its own tab from a blob; this page never renders it.
  const withToast = {
    mutate: (id) => open.mutate(id, { onError: (err) => toast.error(errorMessage(err)) }),
    isPending: open.isPending,
    variables: open.variables,
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.payments.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <Block title={t('orders.payments.attempts')} query={payments} empty={t('orders.payments.noAttempts')}>
          {(items) => items.map((payment) => <PaymentRow key={payment.id} payment={payment} />)}
        </Block>
        <Block title={t('orders.payments.documents')} query={invoices} empty={t('orders.payments.noDocuments')}>
          {(items) =>
            items.map((invoice) => <InvoiceRow key={invoice.id} invoice={invoice} open={withToast} />)
          }
        </Block>
        <Block title={t('orders.payments.refunds')} query={refunds} empty={t('orders.payments.noRefunds')}>
          {(items) => items.map((refund) => <RefundRow key={refund.id} refund={refund} />)}
        </Block>
      </CardContent>
    </Card>
  );
}
