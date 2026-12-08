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
