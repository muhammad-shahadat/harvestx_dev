import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Boxes } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePageParams } from '@/features/admin/usePage';
import { useLogisticsOrders } from '@/features/logistics/api';
import { AddOrderToRunDialog } from '@/features/logistics/components/AddToRun';
import DeliveryPlanDialog from '@/features/logistics/components/DeliveryPlanDialog';
import LogisticsOrderCard from '@/features/logistics/components/LogisticsOrderCard';
import OrderContactsSheet from '@/features/logistics/components/OrderContactsSheet';
import { ORDER_STAGES, pick } from '@/features/logistics/logisticsRules';

/**
 * /logistics/orders: two tabs. "Awaiting plan" are agreed orders with no delivery charge or schedule yet; "Awaiting
 * assignment" are paid orders that wait for a run. The plan form, the run picker and the contacts sheet open from the cards.
 */
export default function LogisticsOrdersPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const stage = pick(params.get('stage'), ORDER_STAGES, 'awaiting_plan');
  const list = useLogisticsOrders({ stage, ...usePageParams() });
  const [planning, setPlanning] = useState(null);
  const [contacts, setContacts] = useState(null);
  const [assigning, setAssigning] = useState(null);

  function onTab(next) {
    const copy = new URLSearchParams(params);
    copy.set('stage', next);
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  let body;
  if (list.isPending) body = <CardGridSkeleton count={4} />;
  else if (list.isError) body = <ErrorState error={list.error} onRetry={list.refetch} />;
  else if (list.data.items.length === 0) {
    body = (
      <EmptyState
        icon={Boxes}
        title={t(`logistics.orders.empty.${stage}.title`)}
        description={t(`logistics.orders.empty.${stage}.text`)}
      />
    );
  } else {
    body = (
      <ul className="grid gap-4 lg:grid-cols-2">
        {list.data.items.map((order) => (
          <li key={order.id}>
            <LogisticsOrderCard
              order={order}
              stage={stage}
              onPlan={setPlanning}
              onContacts={setContacts}
              onAssign={setAssigning}
            />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('logistics.orders.title')} subtitle={t('logistics.orders.subtitle')} />
      <Tabs value={stage} onValueChange={onTab}>
        <TabsList className="h-auto w-max">
          {ORDER_STAGES.map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {t(`logistics.orders.tabs.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {body}
      <Pagination pagination={list.data?.pagination} />
      {planning && (
        <DeliveryPlanDialog key={planning.id} order={planning} onClose={() => setPlanning(null)} />
      )}
      {assigning && (
        <AddOrderToRunDialog
          key={assigning.id}
          order={assigning}
          onClose={() => setAssigning(null)}
        />
      )}
      <OrderContactsSheet order={contacts} onClose={() => setContacts(null)} />
    </div>
  );
}
