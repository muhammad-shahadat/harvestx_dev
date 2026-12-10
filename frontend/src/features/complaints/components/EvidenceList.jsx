import { Image as ImageIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useEvidenceLink } from '@/features/complaints/api';
import { toLocaleDigits } from '@/lib/format';
import { formatFileSize } from '@/lib/files';
import { openUrlInNewTab } from '@/lib/openBlob';
import { useLang } from '@/hooks/useLang';

/**
 * The photos of a complaint or of one reply. Nothing is loaded until a button is pressed: the server then gives a short
 * link to that one photo, which opens in a new tab. The link is not kept, since it expires.
 */
export default function EvidenceList({ complaintId, items }) {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const link = useEvidenceLink();
  if (items.length === 0) return null;

  function open(attachmentId) {
    link.mutate(
      { id: complaintId, attachmentId },
      {
        onSuccess: ({ url }) => openUrlInNewTab(url),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  }

  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('complaints.evidence.listLabel')}>
      {items.map((item, index) => {
        const opening = link.isPending && link.variables?.attachmentId === item.attachment_id;
        return (
          <li key={item.attachment_id}>
            <LoadingButton
              type="button"
              variant="outline"
              className="h-11"
              pending={opening}
              disabled={link.isPending}
              onClick={() => open(item.attachment_id)}
            >
              {!opening && <ImageIcon className="size-4" aria-hidden="true" />}
              {t('complaints.evidence.open', { n: toLocaleDigits(index + 1, lang) })}
              <span className="text-muted-foreground">({formatFileSize(item.byte_size)})</span>
            </LoadingButton>
          </li>
        );
      })}
    </ul>
  );
}
