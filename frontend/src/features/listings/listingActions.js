// Which state changes a listing status allows (the server enforces the same rules: 409 INVALID_LISTING_STATE).
const CLOSED = ['archived', 'removed'];

export const canPause = (status) => status === 'live';
export const canResume = (status) => status === 'paused';
export const canArchive = (status) => !CLOSED.includes(status);
export const canAdjustStock = (status) => !CLOSED.includes(status);
export const canEditListing = (status) => !CLOSED.includes(status);
