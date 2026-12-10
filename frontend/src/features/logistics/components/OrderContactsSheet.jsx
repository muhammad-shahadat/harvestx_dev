import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrderContacts, useStaffPickupPreparation } from '@/features/logistics/api';
import { CallLink } from '@/features/logistics/components/LogisticsParts';
import { placeText } from '@/features/logistics/logisticsRules';
import { useLang } from '@/hooks/useLang';

function Section({ title, children }) {
  return (
    <section className="space-y-3">
      <h3 className="text-base font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Phone numbers and places of the two sides of one order, for operations staff only (the server refuses everyone else).
 * The answer is not kept after the sheet closes (`gcTime: 0` in the hook). Never shown to buyers, farmers or in lists.
 */
export default function OrderContactsSheet({ order, onClose }) {
  const { t } = useTranslation();
  const lang = useLang();
  const contacts = useOrderContacts(order?.id, Boolean(order));
  const preparation = useStaffPickupPreparation(order?.id, Boolean(order));
  const data = contacts.data;
  const address = data?.delivery_address;

  let body;
  if (contacts.isPending) {
    body = (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  } else if (contacts.isError) {
    body = <ErrorState error={contacts.error} onRetry={contacts.refetch} />;
  } else {
    const buyer = data.buyer;
    const farmer = data.farmer;
    const prep = preparation.data;
    body = (
      <div className="space-y-6">
        <Section title={t('logistics.contacts.farmer')}>
          <p className="font-medium">{farmer.full_name}</p>
          <CallLink number={farmer.mobile_number} label={farmer.full_name} />
          <KeyValueList
            items={[
              {
                label: t('logistics.contacts.pickupPlace'),
                value: data.pickup_location ?? t('logistics.contacts.notSet'),
              },
              {
                label: t('logistics.contacts.pickupWindow'),
                value: data.pickup_window_start ? (
                  <>
                    <DateTime value={data.pickup_window_start} /> –{' '}
                    <DateTime value={data.pickup_window_end} />
                  </>
                ) : (
                  t('logistics.contacts.notSet')
                ),
              },
              ...(prep
                ? [
                    { label: t('logistics.contacts.packaging'), value: prep.packaging_details },
                    { label: t('logistics.contacts.packages'), value: String(prep.package_count) },
                    {
                      label: t('logistics.contacts.ready'),
                      value: prep.ready_at ? (
                        <DateTime value={prep.ready_at} />
                      ) : (
                        t('logistics.contacts.notReady')
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Section>
        <Section title={t('logistics.contacts.buyer')}>
          <p className="font-medium">{buyer.business_name ?? buyer.full_name}</p>
          {buyer.contact_person && (
            <p className="text-sm text-muted-foreground">{buyer.contact_person}</p>
          )}
          <CallLink number={buyer.mobile_number} label={buyer.full_name} />
          {buyer.business_mobile && buyer.business_mobile !== buyer.mobile_number && (
            <CallLink
              number={buyer.business_mobile}
              label={t('logistics.contacts.businessNumber')}
            />
          )}
          {address && (
            <KeyValueList
              items={[
                { label: t('logistics.contacts.deliverTo'), value: placeText(address, lang) },
                ...(address.address_line
                  ? [{ label: t('logistics.contacts.street'), value: address.address_line }]
                  : []),
                ...(address.landmark
                  ? [{ label: t('logistics.contacts.landmark'), value: address.landmark }]
                  : []),
              ]}
            />
          )}
        </Section>
      </div>
    );
  }

  return (
    <Sheet open={Boolean(order)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>
            {t('logistics.contacts.title', { number: order?.order_number ?? '' })}
          </SheetTitle>
          <SheetDescription>{t('logistics.contacts.help')}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">{body}</div>
      </SheetContent>
    </Sheet>
  );
}
