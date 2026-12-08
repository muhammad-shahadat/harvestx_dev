import { useState } from 'react';

/**
 * The photos picked for one complaint or reply, as FileUploader items. The photos travel in ONE request with the text,
 * so they share one progress value: all of them show it together. A network or server fault leaves them 'error' (the
 * retry button sends everything again); a refusal by the server puts them back to 'ready' so the user can change them.
 */
export function useEvidenceItems() {
  const [items, setItems] = useState([]);
  const setAll = (patch) => setItems((list) => list.map((item) => ({ ...item, ...patch })));
  return {
    items,
    setItems,
    files: items.map((item) => item.file),
    begin: () => setAll({ status: 'uploading', progress: 0, error: null }),
    progress: (value) => setAll({ progress: value }),
    failRetryable: (message) => setAll({ status: 'error', progress: 0, error: message }),
    failReady: () => setAll({ status: 'ready', progress: 0, error: null }),
    reset: () => setItems([]),
  };
}
