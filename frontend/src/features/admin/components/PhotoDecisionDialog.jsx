import { useTranslation } from 'react-i18next';
import ConfirmDialog from '@/components/common/ConfirmDialog';

/**
 * One photo decision. Approving may carry a note; the other two need a reason the farmer reads.
 * Rejecting says it rejects the listing. `decision` is null while the dialog is closed.
 */
export default function PhotoDecisionDialog({ decision, pending, onCancel, onConfirm }) {
  const { t } = useTranslation();
  const approving = decision === 'approved';
  return (
    <ConfirmDialog
      open={decision !== null}
      onOpenChange={(open) => !open && onCancel()}
      title={decision ? t(`admin.photos.dialog.${decision}.title`) : ''}
      description={decision ? t(`admin.photos.dialog.${decision}.text`) : ''}
      confirmText={decision ? t(`admin.photos.dialog.${decision}.confirm`) : ''}
      destructive={decision === 'rejected'}
      requireReason={!approving}
      askReason={approving}
      pending={pending}
      onConfirm={onConfirm}
    />
  );
}
