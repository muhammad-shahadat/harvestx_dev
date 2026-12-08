import { useState } from 'react';
import { getErrorMessage } from '@/lib/errors';

/**
 * Files of an application form, one list per field name, with upload state for `FileUploader`.
 * `names` are the multipart field names.
 */
export function useDocumentSlots(names) {
  const [slots, setSlots] = useState(() => Object.fromEntries(names.map((name) => [name, []])));

  const mapAll = (change) =>
    setSlots((current) =>
      Object.fromEntries(Object.entries(current).map(([name, items]) => [name, items.map((item) => change(item, name))])),
    );

  return {
    slots,
    setItems: (name, items) => setSlots((current) => ({ ...current, [name]: items })),
    /** [{ name, file }] in field order, for the multipart body. */
    files: () => Object.entries(slots).flatMap(([name, items]) => items.map((item) => ({ name, file: item.file }))),
    startUpload: () => mapAll((item) => ({ ...item, status: 'uploading', progress: 0, error: null })),
    setProgress: (progress) => mapAll((item) => (item.status === 'uploading' ? { ...item, progress } : item)),
    finish: () => mapAll((item) => ({ ...item, status: 'done', progress: 100 })),
    /**
     * After a failed submit. A file the server named gets its message. Without such a message a network or server
     * failure marks every file failed (retry sends again); a rejected text field leaves the files untouched.
     */
    fail: (err, t) => {
      const byField = Object.fromEntries((err.errors ?? []).filter((e) => e.field).map((e) => [e.field, e.message]));
      const transport = err.status === 0 || err.status >= 500 || err.code === 'UPLOAD_REJECTED';
      mapAll((item, name) => {
        if (byField[name]) return { ...item, status: 'error', error: byField[name] };
        if (transport) return { ...item, status: 'error', error: getErrorMessage(err, t) };
        return { ...item, status: 'ready', progress: 0, error: null };
      });
    },
  };
}
