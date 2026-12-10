import { useTranslation } from 'react-i18next';
import FileUploader from '@/components/common/FileUploader';
import { MAX_SUPPORT_ATTACHMENTS } from '@/features/support/schemas';
import { APPLICATION_FILE_RULES } from '@/lib/files';

/** Pictures to go with a message: JPEG, PNG or WebP up to 5 MB each (the server checks the real limits). */
export default function SupportUploader({ items, onChange, onRetry, disabled, error }) {
  const { t } = useTranslation();
  return (
    <FileUploader
      label={t('support.attachments.label')}
      hint={t('support.attachments.hint', { count: MAX_SUPPORT_ATTACHMENTS })}
      accept={APPLICATION_FILE_RULES.accept}
      maxBytes={APPLICATION_FILE_RULES.maxBytes}
      maxCount={MAX_SUPPORT_ATTACHMENTS}
      items={items}
      onChange={onChange}
      onRetry={onRetry}
      disabled={disabled}
      error={error}
    />
  );
}
