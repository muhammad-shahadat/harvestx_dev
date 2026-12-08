import { FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import { useApplicationDocumentLink } from '@/features/admin/api';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

function sizeText(bytes, lang) {
  const kb = bytes / 1024;
  return kb < 1024
    ? `${toLocaleDigits(Math.max(1, Math.round(kb)), lang)} KB`
    : `${toLocaleDigits((kb / 1024).toFixed(1), lang)} MB`;
}

/**
 * Document list of an application. The link is asked for when the admin clicks "Open" and goes straight into a new tab;
 * it is short-lived, so it is never stored.
 */
export default function ApplicationDocuments({ applicationId, documents }) {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const link = useApplicationDocumentLink(applicationId);

  if (!documents?.length) return <p className="text-muted-foreground">{t('admin.applications.noDocuments')}</p>;

  function open(attachmentId) {
    // Open the tab inside the click, so the browser does not block it, then point it at the link.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    link.mutate(attachmentId, {
      onSuccess: ({ url }) => {
        if (tab) tab.location.href = url;
        else window.open(url, '_blank', 'noopener,noreferrer');
      },
      onError: (err) => {
        tab?.close();
        toast.error(errorMessage(err));
      },
    });
  }

  return (
    <ul className="divide-y">
      {documents.map((doc) => (
        <li key={doc.attachment_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-medium">{t(`admin.applications.docType.${doc.doc_type}`, { defaultValue: doc.doc_type })}</p>
              <p className="text-sm text-muted-foreground">{sizeText(doc.byte_size, lang)}</p>
            </div>
          </div>
          <LoadingButton
            variant="outline"
            className="h-11"
            pending={link.isPending && link.variables === doc.attachment_id}
            disabled={link.isPending}
            onClick={() => open(doc.attachment_id)}
          >
            {t('admin.applications.openDocument')}
          </LoadingButton>
        </li>
      ))}
    </ul>
  );
}
