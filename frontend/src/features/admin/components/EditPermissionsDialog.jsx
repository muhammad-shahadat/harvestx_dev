import { useState } from 'react';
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
import { useReplaceStaffPermissions } from '@/features/admin/api';
import PermissionChecklist from '@/features/admin/components/PermissionChecklist';
import { useErrorMessage } from '@/features/admin/useErrorMessage';

/** Edits the permissions of one staff member. The server replaces the whole set, so the full list is sent. */
export default function EditPermissionsDialog({ staff, onClose }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const replace = useReplaceStaffPermissions();
  const [permissions, setPermissions] = useState(staff.permissions ?? []);
  const [error, setError] = useState(null);

  function save() {
    setError(null);
    replace.mutate(
      { id: staff.id, permissions },
      {
        onSuccess: () => {
          toast.success(t('admin.staff.permissionsSaved'));
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('admin.staff.editPermissions')}</DialogTitle>
          <DialogDescription>{staff.full_name}</DialogDescription>
        </DialogHeader>
        <PermissionChecklist value={permissions} onChange={setPermissions} idPrefix="edit-perm" />
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <LoadingButton className="h-11" pending={replace.isPending} onClick={save}>
            {t('common.save')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
