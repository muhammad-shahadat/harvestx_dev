import { useState } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormAlert } from '@/features/auth/components/AuthCard';
import { useLinkOfferListing } from '@/features/demand/api';
import ListingSelect from '@/features/demand/components/ListingSelect';
import { getErrorMessage } from '@/lib/errors';

/** Links one of the farmer's approved listings to a locked offer that has none, so the buyer can order. */
export default function LinkListingDialog({ offer, open, onOpenChange }) {
  const { t } = useTranslation();
  const link = useLinkOfferListing();
  const [listingId, setListingId] = useState('');
  const [error, setError] = useState(null);

  function close(next) {
    if (!next) {
      setListingId('');
      setError(null);
    }
    onOpenChange(next);
  }

  function submit() {
    setError(null);
    link.mutate(
      { id: offer.id, listingId },
      {
        onSuccess: () => {
          toast.success(t('demand.offer.linked'));
          close(false);
        },
        onError: (err) => setError(getErrorMessage(err, t)),
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('demand.offer.linkTitle')}</DialogTitle>
          <DialogDescription>{t('demand.offer.linkText')}</DialogDescription>
        </DialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <ListingSelect id="link-listing" value={listingId} onChange={setListingId} cropId={offer?.demand?.crop_id} allowNone={false} />
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11" onClick={() => close(false)}>
            {t('common.cancel')}
          </Button>
          <LoadingButton className="h-11" pending={link.isPending} disabled={!listingId} onClick={submit}>
            {t('demand.offer.link')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
