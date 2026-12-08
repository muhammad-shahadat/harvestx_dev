import ConfirmDialog from '@/components/common/ConfirmDialog';

/** A ConfirmDialog whose reason is always required (reject, suspend, remove...). */
export default function ReasonDialog(props) {
  return <ConfirmDialog destructive requireReason {...props} />;
}
