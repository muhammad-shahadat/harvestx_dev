const REVOKE_AFTER_MS = 60_000;

/**
 * Opens a downloaded file in a new tab from an object URL. The server's HTML is never put into this page's DOM: the
 * browser loads it as its own document. `noopener` keeps that tab from reaching back to this one. The URL is released
 * a minute later, long after the new tab has read it.
 */
export function openBlobInNewTab(blob) {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

/**
 * Opens a short-lived signed link (a private photo) in a new tab. `noopener` keeps that tab from reaching back to this
 * one. The link is used once, right after it was fetched, and is never stored or shown as text.
 */
export function openUrlInNewTab(url) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Saves a downloaded Blob as a file (the CSV reports). The object URL is released right after the click. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}
