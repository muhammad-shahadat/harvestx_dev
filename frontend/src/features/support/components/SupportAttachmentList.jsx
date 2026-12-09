import { Image as ImageIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useSupportAttachmentLink } from '@/features/support/api';
import { useLang } from '@/hooks/useLang';
import { formatFileSize } from '@/lib/files';
import { toLocaleDigits } from '@/lib/format';
import { openUrlInNewTab } from '@/lib/openBlob';

/** The files of one message. Nothing loads until a button is pressed; the short link opens in a new tab, never kept. */
export default function SupportAttachmentList({ requestId, items }) {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const link = useSupportAttachmentLink();
  if (!items || items.length === 0) return null;

  function open(attachmentId) {
    link.mutate(
      { id: requestId, attachmentId },
      {
        onSuccess: ({ url }) => openUrlInNewTab(url),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  }

  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('support.attachments.listLabel')}>
      {items.map((item, index) => {
        const opening = link.isPending && link.variables?.attachmentId === item.id;
        return (
          <li key={item.id}>
            <LoadingButton
              type="button"
              variant="outline"
              className="h-11"
              pending={opening}
              disabled={link.isPending}
              onClick={() => open(item.id)}
            >
              {!opening && <ImageIcon className="size-4" aria-hidden="true" />}
              {t('support.attachments.open', { n: toLocaleDigits(index + 1, lang) })}
              <span className="text-muted-foreground">({formatFileSize(item.byte_size)})</span>
            </LoadingButton>
          </li>
        );
      })}
    </ul>
  );
}
