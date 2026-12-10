import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { CircleCheck, Plus, Send, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useCancelRun, useCompleteRun, useDispatchRun, useRun } from '@/features/logistics/api';
import { AddRunOrderDialog } from '@/features/logistics/components/AddToRun';
import { CallLink, CropQuantity, Place } from '@/features/logistics/components/LogisticsParts';
import { runActions } from '@/features/logistics/logisticsRules';
import { useLang } from '@/hooks/useLang';
import { formatDate, pickName, toLocaleDigits } from '@/lib/format';

/**
 * /logistics/runs/:id: the run and what it carries. Add an order (planned runs), dispatch, complete (every shipment is
 * delivered or in exception) and cancel (only before any pickup). Each button says what happens first; the server decides.
 */
export default function LogisticsRunDetailPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const run = useRun(id);
  const dispatch = useDispatchRun();
  const complete = useCompleteRun();
  const cancel = useCancelRun();
  const [confirm, setConfirm] = useState(null); // 'dispatch' | 'complete' | 'cancel'
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState(null); // { message, details[] }

  if (run.isPending) return <PageSkeleton />;
  if (run.isError) {
    return run.error.status === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState error={run.error} onRetry={run.refetch} />
    );
  }

  const data = run.data;
  const actions = runActions(data);
  const mutations = { dispatch, complete, cancel };

  function act(kind) {
    setProblem(null);
    mutations[kind].mutate(id, {
      onSuccess: (result) => {
        setConfirm(null);
        toast.success(t(`logistics.runs.done.${kind}`));
        const left = result?.excluded_order_ids?.length ?? 0;
        if (kind === 'dispatch' && left > 0)
          toast.info(t('logistics.runs.leftOut', { count: toLocaleDigits(left, lang) }));
      },
      onError: (err) => {
        setConfirm(null);
        setProblem({
          message: errorMessage(err),
          details: (err.errors ?? []).map((item) => item.message),
        });
      },
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('logistics.runs.detailTitle', { date: formatDate(data.run_date, lang) })}
        subtitle={data.partner_name}
        backTo="/logistics/runs"
        badge={<StatusBadge kind="run" value={data.status} />}
        actions={
          <>
            {actions.add && (
              <Button variant="outline" className="h-11" onClick={() => setAdding(true)}>
                <Plus className="size-5" aria-hidden="true" />
                {t('logistics.runs.addOrder')}
              </Button>
            )}
            {actions.dispatch && (
              <Button className="h-11" onClick={() => setConfirm('dispatch')}>
                <Send className="size-5" aria-hidden="true" />
                {t('logistics.runs.dispatch')}
              </Button>
            )}
            {actions.complete && (
              <Button className="h-11" onClick={() => setConfirm('complete')}>
                <CircleCheck className="size-5" aria-hidden="true" />
                {t('logistics.runs.complete')}
              </Button>
            )}
            {actions.cancel && (
              <Button variant="destructive" className="h-11" onClick={() => setConfirm('cancel')}>
                <XCircle className="size-5" aria-hidden="true" />
                {t('logistics.runs.cancel')}
              </Button>
            )}
          </>
        }
      />

      {problem && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>{problem.message}</AlertTitle>
          {problem.details.length > 0 && (
            <AlertDescription>
              <ul className="list-disc ps-5">
                {problem.details.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </AlertDescription>
          )}
        </Alert>
      )}

      <Card>
        <CardContent className="pt-6">
          <KeyValueList
            items={[
              { label: t('logistics.runs.partner'), value: data.partner_name },
              {
                label: t('logistics.runs.phone'),
                value: <CallLink number={data.partner_contact_phone} label={data.partner_name} />,
              },
              {
                label: t('logistics.runs.vehicle'),
                value: [data.partner_vehicle_type, data.vehicle_reg].filter(Boolean).join(' · '),
              },
              {
                label: t('logistics.runs.district'),
                value: pickName(
                  { name_bn: data.district_name_bn, name_en: data.district_name_en },
                  lang,
                ),
              },
              { label: t('logistics.runs.date'), value: formatDate(data.run_date, lang) },
            ]}
          />
        </CardContent>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          {t('logistics.runs.shipments', { count: toLocaleDigits(data.shipments.length, lang) })}
        </h2>
        {data.shipments.length === 0 ? (
          <EmptyState
            title={t('logistics.runs.noShipmentsTitle')}
            description={t('logistics.runs.noShipmentsText')}
          />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {data.shipments.map((shipment) => (
              <li key={shipment.id}>
                <Card>
                  <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
                    <CardTitle className="text-base">{shipment.order_number}</CardTitle>
                    <StatusBadge kind="shipment" value={shipment.status} />
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <CropQuantity row={shipment} />
                    {shipment.order_status === 'cancelled' && (
                      <p className="text-destructive-text">{t('logistics.runs.orderCancelled')}</p>
                    )}
                    <p>
                      <span className="text-muted-foreground">{t('logistics.orders.to')}: </span>
                      <Place place={shipment.destination} />
                    </p>
                    {shipment.pickup_location && (
                      <p>
                        <span className="text-muted-foreground">
                          {t('logistics.orders.pickupPlace')}:{' '}
                        </span>
                        {shipment.pickup_location}
                      </p>
                    )}
                    {shipment.pickup_window_start && (
                      <p>
                        <span className="text-muted-foreground">
                          {t('logistics.orders.pickupWindow')}:{' '}
                        </span>
                        <DateTime value={shipment.pickup_window_start} /> –{' '}
                        <DateTime value={shipment.pickup_window_end} />
                      </p>
                    )}
                    <Button asChild variant="outline" className="h-11">
                      <Link to={`/logistics/shipments/${shipment.id}`}>
                        {t('logistics.runs.openShipment')}
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {adding && <AddRunOrderDialog run={data} onClose={() => setAdding(false)} />}
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={t(`logistics.runs.confirm.${confirm}.title`)}
          description={t(`logistics.runs.confirm.${confirm}.text`)}
          confirmText={t(`logistics.runs.${confirm}`)}
          destructive={confirm === 'cancel'}
          pending={mutations[confirm].isPending}
          onConfirm={() => act(confirm)}
        />
      )}
    </div>
  );
}
