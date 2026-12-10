import { z } from 'zod';
import { dhakaInputToIso, isoToDhakaInput } from '@/lib/format';

// Same limits as the server (backend/src/config/delivery.js, pickupPreparationValidator.js). The server stays the
// authority.
export const PICKUP_LOCATION_MAX = 300;
export const PACKAGING_MAX = 1000;
export const MAX_PACKAGES = 100_000;

const noControl = (value) => !/\p{Cc}/u.test(value);
const noControlExceptLines = (value) => !/[^\P{Cc}\n\r\t]/u.test(value);

/**
 * Pickup preparation form. The window is typed as Dhaka time in two `datetime-local` inputs. `now` is a Date, passed
 * in so a test can fix it. Messages are i18n keys.
 */
export function pickupPreparationSchema(now = new Date()) {
  return z
    .object({
      pickup_location: z
        .string()
        .trim()
        .min(1, 'validation.required')
        .max(PICKUP_LOCATION_MAX, 'validation.tooLong')
        .refine(noControl, 'validation.badCharacters'),
      window_start: z
        .string()
        .min(1, 'validation.required')
        .refine((v) => dhakaInputToIso(v) !== '', 'validation.dateTime'),
      window_end: z
        .string()
        .min(1, 'validation.required')
        .refine((v) => dhakaInputToIso(v) !== '', 'validation.dateTime'),
      packaging_details: z
        .string()
        .trim()
        .min(1, 'validation.required')
        .max(PACKAGING_MAX, 'validation.tooLong')
        .refine(noControlExceptLines, 'validation.badCharacters'),
      package_count: z
        .string()
        .trim()
        .min(1, 'validation.required')
        .refine((v) => /^[1-9]\d*$/.test(v) && Number(v) <= MAX_PACKAGES, 'fulfilment.pickup.errors.count'),
    })
    .superRefine((values, ctx) => {
      const start = dhakaInputToIso(values.window_start);
      const end = dhakaInputToIso(values.window_end);
      if (!start || !end) return;
      if (end <= start) {
        ctx.addIssue({ code: 'custom', path: ['window_end'], message: 'fulfilment.pickup.errors.endBeforeStart' });
      } else if (Date.parse(end) <= now.getTime()) {
        ctx.addIssue({ code: 'custom', path: ['window_end'], message: 'fulfilment.pickup.errors.endPast' });
      }
    });
}

export const emptyPickupForm = {
  pickup_location: '',
  window_start: '',
  window_end: '',
  packaging_details: '',
  package_count: '',
};

/** Form fields by the name the server uses for them, so a 422 lands on the right input. */
export const SERVER_FIELD = {
  pickup_location: 'pickup_location',
  pickup_window_start: 'window_start',
  pickup_window_end: 'window_end',
  packaging_details: 'packaging_details',
  package_count: 'package_count',
};

/** Form values from a saved preparation (GET /orders/:id/pickup-preparation), or the empty form. */
export function toPickupForm(preparation) {
  if (!preparation) return emptyPickupForm;
  return {
    pickup_location: preparation.pickup_location ?? '',
    window_start: isoToDhakaInput(preparation.pickup_window_start),
    window_end: isoToDhakaInput(preparation.pickup_window_end),
    packaging_details: preparation.packaging_details ?? '',
    package_count: String(preparation.package_count ?? ''),
  };
}

/** Body of PUT /orders/:id/pickup-preparation from validated form values. */
export function toPickupBody(values) {
  return {
    pickup_location: values.pickup_location.trim(),
    pickup_window_start: dhakaInputToIso(values.window_start),
    pickup_window_end: dhakaInputToIso(values.window_end),
    packaging_details: values.packaging_details.trim(),
    package_count: Number(values.package_count),
  };
}
