export const FILTER_KEYS = ['district_id', 'upazila_id', 'crop_id'];

/** Search text and filters of /browse, as the URL's `q`, `district_id`, `upazila_id`, `crop_id` and `page`. */
export function readBrowseParams(params) {
  const out = {};
  const q = params.get('q')?.trim();
  if (q) out.q = q;
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value && /^\d+$/.test(value)) out[key] = value;
  }
  const page = Number(params.get('page'));
  if (Number.isInteger(page) && page > 1) out.page = page;
  return out;
}
