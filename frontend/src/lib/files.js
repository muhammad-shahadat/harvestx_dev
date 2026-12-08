/** Limits for application documents. The server checks the real limit and its message is shown. */
export const APPLICATION_FILE_RULES = Object.freeze({
  accept: ['image/jpeg', 'image/png', 'image/webp'],
  maxBytes: 5 * 1024 * 1024,
});

let counter = 0;
/** Local id for a picked file. */
export const newFileId = () => `file-${Date.now()}-${(counter += 1)}`;

/**
 * Checks one file on the client. Returns null when fine, else 'type' or 'size'.
 * @param {File} file
 * @param {{ accept: string[], maxBytes: number }} rules
 */
export function checkFile(file, { accept, maxBytes }) {
  if (!accept.includes(file.type)) return 'type';
  if (file.size > maxBytes) return 'size';
  return null;
}

/** An item of FileUploader: `{ id, file, status: 'ready' | 'uploading' | 'done' | 'error', progress, error }`. */
export const toFileItem = (file) => ({ id: newFileId(), file, status: 'ready', progress: 0, error: null });

/** "1.4 MB" / "320 KB". Digits stay Latin: file sizes are technical values. */
export function formatFileSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
