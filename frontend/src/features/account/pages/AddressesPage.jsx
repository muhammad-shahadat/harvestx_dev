import { useState } from 'react';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import AddressForm from '@/features/account/components/AddressForm';
import { useAddresses, useArchiveAddress, useCreateAddress, useUpdateAddress } from '@/features/account/api';
import { fromAddress, toAddressBody } from '@/features/account/schemas';
import { useLang } from '@/hooks/useLang';
import { getErrorMessage } from '@/lib/errors';
import { pickName } from '@/lib/format';

/** /account/addresses: cards with a default badge; add and edit in a sheet; archive with a confirm. */
export default function AddressesPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const addresses = useAddresses();
  const create = useCreateAddress();
  const update = useUpdateAddress();
  const archive = useArchiveAddress();
  // `editing`: null (closed), 'new', or the address being edited.
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);

  const isNew = editing === 'new';

  async function save(values) {
    const body = toAddressBody(values);
    if (isNew) await create.mutateAsync(body);
    else await update.mutateAsync({ id: editing.id, ...body });
    toast.success(t('account.address.saved'));
    setEditing(null);
  }

  function confirmArchive() {
    archive.mutate(removing.id, {
      onSuccess: () => {
        toast.success(t('account.address.archived'));
        setRemoving(null);
      },
      onError: (err) => {
        toast.error(getErrorMessage(err, t));
        setRemoving(null);
      },
    });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={t('account.links.addresses')}
        backTo="/account"
        actions={
          <Button className="h-11" onClick={() => setEditing('new')}>
            <Plus className="size-5" aria-hidden="true" />
            {t('account.address.add')}
          </Button>
        }
      />

      {addresses.isPending && <CardGridSkeleton count={3} />}
      {addresses.isError && <ErrorState error={addresses.error} onRetry={addresses.refetch} />}
      {addresses.data?.length === 0 && (
        <EmptyState
          icon={MapPin}
          title={t('account.address.emptyTitle')}
          description={t('account.address.emptyText')}
          action={
            <Button className="h-11" onClick={() => setEditing('new')}>
              {t('account.address.add')}
            </Button>
          }
        />
      )}
      <ul className="space-y-3">
        {addresses.data?.map((address) => (
          <li key={address.id}>
            <Card>
              <CardContent className="flex items-start gap-3">
                <MapPin className="mt-1 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{address.label || t('account.address.unnamed')}</p>
                    {address.is_default && <Badge variant="success">{t('account.address.default')}</Badge>}
                    <Badge variant="neutral">{t(`account.address.purposes.${address.purpose}`)}</Badge>
                  </div>
                  <p className="break-words">{address.address_line}</p>
                  {address.landmark && <p className="text-sm text-muted-foreground">{address.landmark}</p>}
                  <p className="text-sm text-muted-foreground">
                    {pickName({ name_bn: address.upazila_name_bn, name_en: address.upazila_name_en }, lang)},{' '}
                    {pickName({ name_bn: address.district_name_bn, name_en: address.district_name_en }, lang)}
                  </p>
                </div>
                <div className="flex shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    aria-label={t('account.address.edit')}
                    onClick={() => setEditing(address)}
                  >
                    <Pencil className="size-5" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    aria-label={t('account.address.archive')}
                    onClick={() => setRemoving(address)}
                  >
                    <Trash2 className="size-5" aria-hidden="true" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>

      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{isNew ? t('account.address.add') : t('account.address.edit')}</SheetTitle>
            <SheetDescription className="sr-only">{t('account.address.sheetHelp')}</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
            {editing !== null && (
              <AddressForm
                // A new form for each address, so the fields start from the right values.
                key={isNew ? 'new' : editing.id}
                defaultValues={isNew ? undefined : fromAddress(editing)}
                pending={create.isPending || update.isPending}
                submitText={t('common.save')}
                onSubmit={save}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('account.address.archiveTitle')}
        description={t('account.address.archiveText')}
        confirmText={t('account.address.archive')}
        destructive
        pending={archive.isPending}
        onConfirm={confirmArchive}
      />
    </div>
  );
}
