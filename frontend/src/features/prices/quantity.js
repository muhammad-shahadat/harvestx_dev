/** Quantity for `quantity_kg`: a positive decimal with up to 3 places, at most 1 000 000 (the backend's limits). */
export function isValidQuantity(text) {
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(text)) return false;
  const value = Number(text);
  return value >= 0.001 && value <= 1_000_000;
}
