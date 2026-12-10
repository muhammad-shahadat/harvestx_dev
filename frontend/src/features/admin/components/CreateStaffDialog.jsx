import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCreateStaff } from '@/features/admin/api';
import PermissionChecklist from '@/features/admin/components/PermissionChecklist';
import {
  STAFF_FORM_FIELDS,
  STAFF_ROLE_OPTIONS,
  emptyStaffForm,
  staffSchema,
  toStaffBody,
} from '@/features/admin/schemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import { applyFieldErrors } from '@/lib/errors';

/** New admin or logistics account. The person gets an email link to set the password. */
export default function CreateStaffDialog({ open, onOpenChange }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const create = useCreateStaff();
  const [formError, setFormError] = useState(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(staffSchema),
    defaultValues: emptyStaffForm,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  function close(next) {
    if (!next) {
      reset(emptyStaffForm);
      setFormError(null);
    }
    onOpenChange(next);
  }

  function submit(values) {
    setFormError(null);
    create.mutate(toStaffBody(values), {
      onSuccess: () => {
        toast.success(t('admin.staff.created'));
        close(false);
      },
      onError: (err) => {
        if (err.status === 422 && applyFieldErrors(err, setError, STAFF_FORM_FIELDS)) return;
        setFormError(errorMessage(err));
      },
    });
  }

  const alert = formError ?? errors.root?.server?.message;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('admin.staff.createTitle')}</DialogTitle>
          <DialogDescription>{t('admin.staff.createText')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
          <TextField id="staff-name" label={t('admin.staff.fullName')} error={errors.full_name} {...register('full_name')} />
          <TextField id="staff-email" type="email" label={t('admin.staff.email')} error={errors.email} {...register('email')} />
          <div className="space-y-2">
            <Label htmlFor="staff-role">{t('admin.staff.role')}</Label>
            <Controller
              control={control}
              name="role"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="staff-role" className="h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STAFF_ROLE_OPTIONS.map((role) => (
                      <SelectItem key={role} value={role}>
                        {t(`account.roles.${role}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('admin.staff.permissions')}</legend>
            <Controller
              control={control}
              name="permissions"
              render={({ field }) => (
                <PermissionChecklist value={field.value} onChange={field.onChange} idPrefix="new-perm" />
              )}
            />
          </fieldset>
          {alert && (
            <Alert variant="destructive">
              <AlertDescription>{alert}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => close(false)}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" pending={create.isPending}>
              {t('admin.staff.create')}
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
