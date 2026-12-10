import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Hourglass, LifeBuoy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ErrorState from '@/components/common/ErrorState';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import ReasonDialog from '@/components/common/ReasonDialog';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import ComplaintNotice from '@/features/complaints/components/ComplaintNotice';
import ExcessDecisionDialog from '@/features/fulfilment/components/ExcessDecisionDialog';
import ExtraQuantityNotice from '@/features/fulfilment/components/ExtraQuantityNotice';
import InspectionCard from '@/features/fulfilment/components/InspectionCard';
import PayDifferenceDialog from '@/features/fulfilment/components/PayDifferenceDialog';
import PickupPreparationCard from '@/features/fulfilment/components/PickupPreparationCard';
import ReceiptCodeDialog from '@/features/fulfilment/components/ReceiptCodeDialog';
import ShipmentCard from '@/features/fulfilment/components/ShipmentCard';
import { useAcceptDelivery } from '@/features/fulfilment/api';
import { showsPickupCard } from '@/features/fulfilment/pickupRules';
import VerifiedFarmerBadge from '@/features/browse/components/VerifiedFarmerBadge';
import { partyName } from '@/features/chat/messages';
import { useUnitFor } from '@/features/listings/unitLookup';
import SettlementCard from '@/features/payouts/components/SettlementCard';
import { showsSettlement } from '@/features/payouts/settlementView';
import {
  useCancelOrder,
  useConfirmChanges,
  useDeclineChanges,
  useOrder,
  useOrderAggregation,
  useOrderCheckout,
  useOrderPayments,
  useOrderPickupRecord,
  useOrderPolicies,
  useRejectOrder,
  useRequestCancellation,
} from '@/features/orders/api';
import AcceptOrderDialog from '@/features/orders/components/AcceptOrderDialog';
import ChangeProposalCard from '@/features/orders/components/ChangeProposalCard';
import OrderAggregationCard from '@/features/orders/components/OrderAggregationCard';
import { OrderActionBar, OrderActionCard } from '@/features/orders/components/OrderActionPanel';
import OrderHistoryCard from '@/features/orders/components/OrderHistoryCard';
import OrderPaymentsCard from '@/features/orders/components/OrderPaymentsCard';
import OrderPoliciesCard from '@/features/orders/components/OrderPoliciesCard';
import ProposeChangesDialog from '@/features/orders/components/ProposeChangesDialog';
import ShortfallChoiceDialog from '@/features/orders/components/ShortfallChoiceDialog';
import {
  OrderDeliveryCard,
  OrderItemsCard,
  OrderStatusCard,
} from '@/features/orders/components/OrderSummaryCards';
import {
  ORDER_ACTIONS,
  builtActions,
  getOrderActions,
  isInspectionOpen,
  showsPaymentRecords,
} from '@/features/orders/orderActions';
import { useLang } from '@/hooks/useLang';
import { ROLES } from '@/lib/constants';
import { isApiError } from '@/lib/errors';
import { pickName } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';

/**
 * /orders/:id: one order for its buyer or farmer. Header with the number and badges; status, item and price,
 * delivery, aggregation progress, history and the policies used; the action panel decides from role and status
 * (`getOrderActions`). Later steps add their sections and actions here.
 */
export default function OrderDetailPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const { id } = useParams();
  const suspended = useAuthStore((s) => s.user?.account_status === 'suspended');
  const unitFor = useUnitFor();

  const orderQuery = useOrder(id);
  const order = orderQuery.data;
  const isBuyer = order?.my_role === ROLES.BUYER;
  // The panel reads what the order itself does not carry (FE-Step 13, "Order panel data sources").
  const checkout = useOrderCheckout(id, isBuyer && order?.order_status === 'awaiting_payment');
  const pickupRecord = useOrderPickupRecord(
    id,
    Boolean(order) && order.payment_status !== 'unpaid',
  );
  const aggregation = useOrderAggregation(id, isBuyer);
  // The payments tell whether the difference after an approved extra is still to pay (the same read as the payments card).
  const payments = useOrderPayments(
    id,
    isBuyer &&
      pickupRecord.data?.quantity_adjustment?.buyer_decision === 'approved' &&
      order?.payment_status !== 'unpaid',
  );
  const policies = useOrderPolicies(id, Boolean(order));

  const reject = useRejectOrder();
  const cancel = useCancelOrder();
  const requestCancellation = useRequestCancellation();
  const confirmChanges = useConfirmChanges();
  const declineChanges = useDeclineChanges();
  const acceptDelivery = useAcceptDelivery();
  const [dialog, setDialog] = useState(null);

  if (orderQuery.isPending) return <PageSkeleton />;
  if (orderQuery.isError) {
    if (isApiError(orderQuery.error) && orderQuery.error.status === 404) return <NotFoundState />;
    return <ErrorState error={orderQuery.error} onRetry={orderQuery.refetch} />;
  }

  const actions = getOrderActions({
    order,
    checkout: checkout.data,
    pickupRecord: pickupRecord.data,
    aggregation: aggregation.data,
    payments: payments.data?.items,
  });
  const adjustment = pickupRecord.data?.quantity_adjustment;
  const crop = pickName({ name_bn: order.crop_name_bn, name_en: order.crop_name_en }, lang);
  const unit = unitFor(order);

  function run(mutation, doneKey, reason) {
    mutation.mutate(
      { id, reason },
      {
        onSuccess: () => {
          toast.success(t(doneKey));
          setDialog(null);
        },
        onError: (err) => {
          toast.error(errorMessage(err));
          setDialog(null);
        },
      },
    );
  }

  // After payment the party only asks; an administrator decides. The server's message (a duplicate is a 409) is shown
  // as it is, and the order is read again by the mutation, so the page then says "cancellation requested".
  function askCancellation(reason) {
    requestCancellation.mutate(
      { id, reason },
      {
        onSuccess: () => {
          toast.success(t('orders.requestCancellation.done'));
          setDialog(null);
        },
        onError: (err) => {
          toast.error(errorMessage(err));
          setDialog(null);
        },
      },
    );
  }

  // The buyer answers the proposal on screen, named by its id, so a newer one is never confirmed unseen.
  function answerChange(mutation, doneKey, reason) {
    mutation.mutate(
      { id, proposalId: order.pending_change?.id, reason },
      {
        onSuccess: () => {
          toast.success(t(doneKey));
          setDialog(null);
        },
        onError: (err) => {
          toast.error(errorMessage(err));
          setDialog(null);
        },
      },
    );
  }

  // Accepting ends the inspection and completes the order, so it asks first; the server refuses a late answer.
  function acceptReceived() {
    acceptDelivery.mutate(id, {
      onSuccess: () => {
        toast.success(t('fulfilment.accept.done'));
        setDialog(null);
      },
      onError: (err) => {
        toast.error(errorMessage(err));
        setDialog(null);
      },
    });
  }

  const panelProps = { actions, suspended, onAction: setDialog, orderId: id };
  const hasPanel = builtActions(actions).length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('orders.detail.title', { number: order.order_number })}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>
              {isBuyer ? t('orders.card.farmer') : t('orders.card.buyer')}:{' '}
              {partyName(order.counterpart)}
            </span>
            <VerifiedFarmerBadge show={order.counterpart?.is_verified_farmer} />
          </span>
        }
        backTo="/orders"
        actions={
          <Button asChild variant="outline" className="h-11">
            <Link to={`/support/new?order=${id}`}>
              <LifeBuoy className="size-4" aria-hidden="true" />
              {t('support.getHelp')}
            </Link>
          </Button>
        }
        badge={
          <span className="flex flex-wrap gap-2">
            <StatusBadge kind="order" value={order.order_status} />
            <StatusBadge kind="payment" value={order.payment_status} />
            <StatusBadge kind="delivery" value={order.delivery_status} />
            {order.acceptance_status !== 'not_applicable' && (
              <StatusBadge kind="acceptance" value={order.acceptance_status} />
            )}
          </span>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <OrderStatusCard order={order} />
          {order.order_status === 'cancellation_requested' && (
            <Alert>
              <Hourglass aria-hidden="true" />
              <AlertTitle>{t('orders.requestCancellation.pendingTitle')}</AlertTitle>
              <AlertDescription>{t('orders.requestCancellation.pendingBody')}</AlertDescription>
            </Alert>
          )}
          <ChangeProposalCard order={order} unit={unit} />
          {isBuyer && <ExtraQuantityNotice adjustment={adjustment} payments={payments.data?.items} />}
          {isInspectionOpen(order) && <InspectionCard order={order} />}
          <ComplaintNotice order={order} />
          <OrderItemsCard order={order} crop={crop} unit={unit} />
          <OrderDeliveryCard order={order} />
          {showsPickupCard(order) && <PickupPreparationCard order={order} />}
          {order.payment_status !== 'unpaid' && <ShipmentCard order={order} />}
          {isBuyer && <OrderAggregationCard aggregation={aggregation.data} />}
          {showsPaymentRecords(order) && <OrderPaymentsCard orderId={id} />}
          {showsSettlement(order) && <SettlementCard order={order} unit={unit} />}
          <OrderHistoryCard orderId={id} />
          <OrderPoliciesCard policies={policies} />
        </div>
        {hasPanel && (
          <aside className="lg:col-span-1">
            <div className="lg:sticky lg:top-20">
              <OrderActionCard {...panelProps} />
            </div>
          </aside>
        )}
      </div>

      <OrderActionBar {...panelProps} />

      <AcceptOrderDialog
        orderId={id}
        open={dialog === ORDER_ACTIONS.ACCEPT}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      {isBuyer && (
        <>
          <ExcessDecisionDialog
            adjustment={adjustment}
            unit={unit}
            open={dialog === ORDER_ACTIONS.DECIDE_ADJUSTMENT}
            onOpenChange={(open) => !open && setDialog(null)}
            onApproved={() => setDialog(ORDER_ACTIONS.PAY_DIFFERENCE)}
          />
          <PayDifferenceDialog
            order={order}
            adjustment={adjustment}
            open={dialog === ORDER_ACTIONS.PAY_DIFFERENCE}
            onOpenChange={(open) => !open && setDialog(null)}
          />
          <ReceiptCodeDialog
            orderId={id}
            open={dialog === ORDER_ACTIONS.SHOW_RECEIPT_CODE}
            onOpenChange={(open) => !open && setDialog(null)}
          />
          <ConfirmDialog
            open={dialog === ORDER_ACTIONS.ACCEPT_DELIVERY}
            onOpenChange={(open) => !open && setDialog(null)}
            title={t('fulfilment.accept.title')}
            description={t('fulfilment.accept.description')}
            confirmText={t('fulfilment.accept.confirm')}
            pending={acceptDelivery.isPending}
            onConfirm={acceptReceived}
          />
        </>
      )}
      <ConfirmDialog
        open={dialog === ORDER_ACTIONS.REJECT}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('orders.reject.title')}
        description={t('orders.reject.description')}
        confirmText={t('orders.reject.confirm')}
        reasonLabel={t('orders.reject.reason')}
        destructive
        askReason
        pending={reject.isPending}
        onConfirm={(reason) => run(reject, 'orders.reject.done', reason)}
      />
      <ProposeChangesDialog
        order={order}
        unit={unit}
        open={dialog === ORDER_ACTIONS.PROPOSE_CHANGES}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === ORDER_ACTIONS.CONFIRM_CHANGES}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('orders.confirmChanges.title')}
        description={t('orders.confirmChanges.description')}
        confirmText={t('orders.confirmChanges.confirm')}
        pending={confirmChanges.isPending}
        onConfirm={() => answerChange(confirmChanges, 'orders.confirmChanges.done')}
      />
      <ConfirmDialog
        open={dialog === ORDER_ACTIONS.DECLINE_CHANGES}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('orders.declineChanges.title')}
        description={t('orders.declineChanges.description')}
        confirmText={t('orders.declineChanges.confirm')}
        reasonLabel={t('orders.declineChanges.reason')}
        destructive
        askReason
        pending={declineChanges.isPending}
        onConfirm={(reason) => answerChange(declineChanges, 'orders.declineChanges.done', reason)}
      />
      <ShortfallChoiceDialog
        orderId={id}
        shortfall={aggregation.data?.shortfall}
        open={dialog === ORDER_ACTIONS.SHORTFALL_CHOICE}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === ORDER_ACTIONS.CANCEL}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('orders.cancel.title')}
        description={t(`orders.cancel.description.${order.my_role}`)}
        confirmText={t('orders.cancel.confirm')}
        reasonLabel={t('orders.cancel.reason')}
        destructive
        askReason
        pending={cancel.isPending}
        onConfirm={(reason) => run(cancel, 'orders.cancel.done', reason)}
      />
      <ReasonDialog
        open={dialog === ORDER_ACTIONS.REQUEST_CANCELLATION}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('orders.requestCancellation.title')}
        description={t(`orders.requestCancellation.description.${order.my_role}`)}
        confirmText={t('orders.requestCancellation.confirm')}
        reasonLabel={t('orders.requestCancellation.reason')}
        pending={requestCancellation.isPending}
        onConfirm={askCancellation}
      />
    </div>
  );
}
