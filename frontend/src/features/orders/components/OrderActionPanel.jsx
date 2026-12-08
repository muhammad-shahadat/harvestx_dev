import { Link } from 'react-router';
import {
  Ban,
  Check,
  Clock,
  CreditCard,
  KeyRound,
  PackageCheck,
  PenLine,
  Scale,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  NEEDS_ACTIVE_ACCOUNT,
  ORDER_ACTIONS,
  builtActions,
} from '@/features/orders/orderActions';

const A = ORDER_ACTIONS;

/** Look of each button: its icon and its variant. The first, strongest action of a role is the filled one. */
const LOOK = {
  [A.PAY]: { icon: CreditCard, variant: 'default' },
  [A.ACCEPT]: { icon: Check, variant: 'default' },
  [A.REJECT]: { icon: X, variant: 'destructive' },
  [A.PROPOSE_CHANGES]: { icon: PenLine, variant: 'outline' },
  [A.CONFIRM_CHANGES]: { icon: Check, variant: 'default' },
  [A.DECLINE_CHANGES]: { icon: X, variant: 'destructive' },
  [A.SHORTFALL_CHOICE]: { icon: Clock, variant: 'default' },
  [A.CANCEL]: { icon: X, variant: 'outline' },
  [A.REQUEST_CANCELLATION]: { icon: Ban, variant: 'outline' },
  [A.DECIDE_ADJUSTMENT]: { icon: Scale, variant: 'default' },
  [A.PAY_DIFFERENCE]: { icon: CreditCard, variant: 'default' },
  [A.SHOW_RECEIPT_CODE]: { icon: KeyRound, variant: 'outline' },
  [A.ACCEPT_DELIVERY]: { icon: PackageCheck, variant: 'default' },
  [A.REPORT_PROBLEM]: { icon: TriangleAlert, variant: 'outline' },
};

/** Actions that open a page of their own instead of a dialog: the route of each. */
const PAGE_LINKS = {
  [A.PAY]: (orderId) => `/orders/${orderId}/checkout`,
  [A.REPORT_PROBLEM]: (orderId) => `/orders/${orderId}/complaint`,
};

/**
 * Buttons for the allowed actions, each with one line saying what it does. `suspended` turns off the actions that
 * reserve stock (`NEEDS_ACTIVE_ACCOUNT`); rejecting, declining and cancelling stay open. `onAction` gets the action name. Paying and reporting a problem are links to their own pages, not dialogs.
 */
function Buttons({ actions, suspended, onAction, compact, orderId }) {
  const { t } = useTranslation();
  return (
    <div className={compact ? 'flex flex-wrap gap-2' : 'space-y-4'}>
      {actions.map((action) => {
        const disabled = suspended && NEEDS_ACTIVE_ACCOUNT.includes(action);
        const { icon: Icon, variant } = LOOK[action];
        const label = (
          <>
            <Icon className="size-4" aria-hidden="true" />
            {t(`orders.actions.${action}.label`)}
          </>
        );
        return (
          <div key={action} className={compact ? 'min-w-28 flex-1' : 'space-y-1'}>
            {PAGE_LINKS[action] ? (
              <Button asChild className="h-11 w-full" variant={variant}>
                <Link to={PAGE_LINKS[action](orderId)}>{label}</Link>
              </Button>
            ) : (
              <Button
                type="button"
                className="h-11 w-full"
                variant={variant}
                disabled={disabled}
                onClick={() => onAction(action)}
              >
                {label}
              </Button>
            )}
            {!compact && (
              <p className="text-sm text-muted-foreground">{t(`orders.actions.${action}.hint`)}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** True when a suspended account would see a button it cannot use. */
const blockedBySuspension = (suspended, shown) =>
  suspended && shown.some((action) => NEEDS_ACTIVE_ACCOUNT.includes(action));

/** Desktop: a card in the right column. Renders nothing when there is nothing to do. */
export function OrderActionCard({ actions, suspended, onAction, orderId }) {
  const { t } = useTranslation();
  const shown = builtActions(actions);
  if (shown.length === 0) return null;
  return (
    <Card className="hidden lg:block">
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.actions.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Buttons actions={shown} suspended={suspended} onAction={onAction} orderId={orderId} />
        {blockedBySuspension(suspended, shown) && (
          <p className="text-sm text-muted-foreground">{t('orders.actions.suspended')}</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Mobile: a sticky bar above the bottom navigation holding the actions. */
export function OrderActionBar({ actions, suspended, onAction, orderId }) {
  const { t } = useTranslation();
  const shown = builtActions(actions);
  if (shown.length === 0) return null;
  return (
    <div className="sticky bottom-14 z-10 -mx-4 space-y-2 border-t bg-background px-4 py-3 md:-mx-6 md:px-6 lg:hidden">
      <Buttons compact actions={shown} suspended={suspended} onAction={onAction} orderId={orderId} />
      {blockedBySuspension(suspended, shown) && (
        <p className="text-sm text-muted-foreground">{t('orders.actions.suspended')}</p>
      )}
    </div>
  );
}
