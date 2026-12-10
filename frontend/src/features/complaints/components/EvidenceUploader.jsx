import { useTranslation } from 'react-i18next';
import FileUploader from '@/components/common/FileUploader';
import { MAX_COMPLAINT_PHOTOS } from '@/features/complaints/schemas';
import { APPLICATION_FILE_RULES } from '@/lib/files';

/**
 * Evidence photos: JPEG, PNG or WebP up to 5 MB each, at most five (the server checks the real limits and its message
 * is shown). `items` and `onChange` are the FileUploader's.
 */
export default function EvidenceUploader({ items, onChange, onRetry, disabled, error }) {
  const { t } = useTranslation();
  return (
    <FileUploader
      label={t('complaints.evidence.label')}
      hint={t('complaints.evidence.hint', { count: MAX_COMPLAINT_PHOTOS })}
      accept={APPLICATION_FILE_RULES.accept}
      maxBytes={APPLICATION_FILE_RULES.maxBytes}
      maxCount={MAX_COMPLAINT_PHOTOS}
      items={items}
      onChange={onChange}
      onRetry={onRetry}
      disabled={disabled}
      error={error}
    />
  );
}
