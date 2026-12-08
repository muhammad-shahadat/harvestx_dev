import { Link } from 'react-router';
import { Loader2, ShoppingCart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useOrderDraft } from '@/features/chat/api';
import { getErrorMessage } from '@/lib/errors';

/**
 * Buyer's "Make an order" button. It reads the order draft only to know whether an order can start from this thread
 * (an offer with no linked listing, or a listing that is no longer open, cannot); FE-Step 12 reads the terms again.
 */
export default function OrderButton({ conversationId, suspended }) {
  const { t } = useTranslation();
  const draft = useOrderDraft(conversationId, true);
  const label = t('chat.makeOrder');

  if (draft.isPending) {
    return (
      <Button className="h-11 gap-2" disabled aria-busy="true">
        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
        {label}
      </Button>
    );
  }
  if (draft.isError) {
    const known = t(`chat.draftErrors.${draft.error?.code}`, { defaultValue: '' });
    return (
      <div className="space-y-1">
        <Button className="h-11 gap-2" disabled>
          <ShoppingCart className="size-5" aria-hidden="true" />
          {label}
        </Button>
        <p className="text-sm text-muted-foreground">{known || getErrorMessage(draft.error, t)}</p>
      </div>
    );
  }
  if (suspended) {
    return (
      <Button className="h-11 gap-2" disabled>
        <ShoppingCart className="size-5" aria-hidden="true" />
        {label}
      </Button>
    );
  }
  return (
    <Button asChild className="h-11 gap-2">
      <Link to={`/orders/new?conversation=${conversationId}`}>
        <ShoppingCart className="size-5" aria-hidden="true" />
        {label}
      </Link>
    </Button>
  );
}
