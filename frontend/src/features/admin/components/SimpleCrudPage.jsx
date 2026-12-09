import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DataTable from '@/components/common/DataTable';
import EmptyState from '@/components/common/EmptyState';
import LoadingButton from '@/components/common/LoadingButton';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { applyFieldErrors } from '@/lib/errors';

/**
 * The page every master-data screen uses: a table, an "Add" button and a sheet with the form.
 *
 * `query`: a React Query result whose data is `{ items, pagination? }`. `columns`: TanStack column defs (an actions column is
 * added when `canEdit`). `form`:
 *   `schema`      zod schema (or `(record) => schema`, record is null when adding)
 *   `defaults`    `(record) => default values`
 *   `fields`      `({ register, control, errors, record, isNew, watch, setValue }) => JSX`
 *   `submit`      `(values, record) => Promise`, the mutation; a 422 puts field errors on the fields in `fieldNames`
 *   `fieldNames`  the field names the server may name in a 422
 *   `title`, `description`  `(record) => text`
 *   `extra`       `(record) => JSX` shown under the form when editing (crop aliases)
 * `rowActions(item)` adds buttons beside "Edit". `canEdit={false}` makes the page read-only; `allowEdit={false}` removes the Edit
 * button (add and row actions only); `bare` leaves out the title (the page sits inside tabs).
 */
export default function SimpleCrudPage({
  title,
  subtitle,
  addLabel,
  canEdit = true,
  allowEdit = true,
  bare = false,
  query,
  columns,
  filters,
  emptyIcon,
  emptyTitle,
  emptyText,
  form,
  rowActions,
  headerActions,
  below,
}) {
  const { t } = useTranslation();
  const [sheet, setSheet] = useState(null); // { id } of a record, or { id: null } for a new one
  const items = query.data?.items;
  // The record is read from the list every time, so it stays current after a change (alias added, name edited).
  const record = sheet?.id == null ? null : (items?.find((item) => String(item.id) === String(sheet.id)) ?? null);

  const allColumns = canEdit && (allowEdit || rowActions)
    ? [
        ...columns,
        {
          id: 'actions',
          header: t('catalogue.actions'),
          meta: { align: 'right' },
          cell: ({ row }) => (
            <div className="flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
              {rowActions?.(row.original)}
              {allowEdit && (
                <Button variant="outline" className="h-11 md:h-10" onClick={() => setSheet({ id: row.original.id })}>
                  {t('catalogue.edit')}
                </Button>
              )}
            </div>
          ),
        },
      ]
    : columns;

  const headerButtons = (
    <>
      {headerActions}
      {canEdit && addLabel && (
        <Button className="h-11" onClick={() => setSheet({ id: null })}>
          <Plus className="size-5" aria-hidden="true" />
          {addLabel}
        </Button>
      )}
    </>
  );

  return (
    <div className="space-y-6">
      {bare ? (
        <div className="flex flex-wrap items-center justify-end gap-2">{headerButtons}</div>
      ) : (
        <PageHeader title={title} subtitle={subtitle} actions={headerButtons} />
      )}
      <DataTable
        columns={allColumns}
        data={items}
        getRowId={(row) => String(row.id)}
        isLoading={query.isPending}
        error={query.error}
        onRetry={query.refetch}
        filters={filters}
        empty={<EmptyState icon={emptyIcon} title={emptyTitle} description={emptyText} />}
      />
      <Pagination pagination={query.data?.pagination} />
      {below}
      {sheet && (
        <Sheet open onOpenChange={(open) => !open && setSheet(null)}>
          <SheetContent className="w-full overflow-y-auto sm:max-w-md">
            {sheet.id != null && !record ? (
              <SheetHeader>
                <SheetTitle>{t('errors.NOT_FOUND')}</SheetTitle>
                <SheetDescription />
              </SheetHeader>
            ) : (
              <CrudForm key={sheet.id ?? 'new'} form={form} record={record} onClose={() => setSheet(null)} />
            )}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

function CrudForm({ form, record, onClose }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const [formError, setFormError] = useState(null);
  const isNew = !record;
  const schema = typeof form.schema === 'function' ? form.schema(record) : form.schema;
  const methods = useForm({
    resolver: zodResolver(schema),
    defaultValues: form.defaults(record),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = methods;

  async function submit(values) {
    setFormError(null);
    try {
      await form.submit(values, record);
      toast.success(t(isNew ? 'catalogue.created' : 'catalogue.saved'));
      onClose();
    } catch (err) {
      if (err.status === 422 && applyFieldErrors(err, setError, form.fieldNames)) return;
      setFormError(errorMessage(err));
    }
  }

  const alert = formError ?? errors.root?.server?.message;

  return (
    <>
      <SheetHeader>
        <SheetTitle>{form.title(record)}</SheetTitle>
        <SheetDescription>{form.description?.(record)}</SheetDescription>
      </SheetHeader>
      <div className="space-y-6 px-4 pb-4">
        <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4" aria-label={form.title(record)}>
          {form.fields({ register, control, errors, record, isNew, watch, setValue })}
          {alert && (
            <Alert variant="destructive">
              <AlertDescription>{alert}</AlertDescription>
            </Alert>
          )}
          <SheetFooter className="gap-2 p-0">
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" pending={isSubmitting}>
              {t('common.save')}
            </LoadingButton>
          </SheetFooter>
        </form>
        {record && form.extra?.(record)}
      </div>
    </>
  );
}
