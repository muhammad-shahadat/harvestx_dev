import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ORDER_ACTIONS, builtActions } from '@/features/orders/orderActions';

/**
 * Buttons for the allowed actions, each with one line saying what it does. `suspended` turns the accept button off
 * (accepting reserves stock; rejecting and cancelling stay open). `onAction` gets the action name.
 */
function Buttons({ actions, suspended, onAction, compact }) {
  const { t } = useTranslation();
  return (
    <div className={compact ? 'flex gap-2' : 'space-y-4'}>
      {actions.map((action) => {
        const disabled = action === ORDER_ACTIONS.ACCEPT && suspended;
        const primary = action === ORDER_ACTIONS.ACCEPT;
        const Icon = action === ORDER_ACTIONS.ACCEPT ? Check : X;
        return (
          <div key={action} className={compact ? 'flex-1' : 'space-y-1'}>
            <Button
              type="button"
              className="h-11 w-full"
              variant={
                primary ? 'default' : action === ORDER_ACTIONS.REJECT ? 'destructive' : 'outline'
              }
              disabled={disabled}
              onClick={() => onAction(action)}
            >
              <Icon className="size-4" aria-hidden="true" />
              {t(`orders.actions.${action}.label`)}
            </Button>
            {!compact && (
              <p className="text-sm text-muted-foreground">{t(`orders.actions.${action}.hint`)}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Desktop: a card in the right column. Renders nothing when there is nothing to do. */
export function OrderActionCard({ actions, suspended, onAction }) {
  const { t } = useTranslation();
  const shown = builtActions(actions);
  if (shown.length === 0) return null;
  return (
    <Card className="hidden lg:block">
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.actions.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Buttons actions={shown} suspended={suspended} onAction={onAction} />
        {suspended && shown.includes(ORDER_ACTIONS.ACCEPT) && (
          <p className="text-sm text-muted-foreground">{t('orders.actions.suspended')}</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Mobile: a sticky bar above the bottom navigation holding the actions. */
export function OrderActionBar({ actions, suspended, onAction }) {
  const { t } = useTranslation();
  const shown = builtActions(actions);
  if (shown.length === 0) return null;
  return (
    <div className="sticky bottom-14 z-10 -mx-4 space-y-2 border-t bg-background px-4 py-3 md:-mx-6 md:px-6 lg:hidden">
      <Buttons compact actions={shown} suspended={suspended} onAction={onAction} />
      {suspended && shown.includes(ORDER_ACTIONS.ACCEPT) && (
        <p className="text-sm text-muted-foreground">{t('orders.actions.suspended')}</p>
      )}
    </div>
  );
}
