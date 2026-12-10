// FR-38d. An export is never paged or silently cut short, so these bound one request instead.
export const EXPORT_FORMATS = ['json', 'csv'];
export const EXPORT_MAX_DAYS = 366;
export const EXPORT_MAX_ROWS = 50_000;
