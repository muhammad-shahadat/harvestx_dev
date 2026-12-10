import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import NewListingPage from '@/features/listings/pages/NewListingPage';
import ListingPhotoManager from '@/features/listings/components/ListingPhotoManager';
import { toCreateBody, createListingSchema, emptyListingForm } from '@/features/listings/schemas';

// The searchable pickers are Radix popovers; plain inputs keep these tests about the wizard.
vi.mock('@/components/common/CropPicker', () => ({
  default: ({ id, value, onChange }) => <input id={id} aria-label="crop" value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock('@/components/common/UnitSelect', () => ({
  default: ({ id, value, onChange }) => <input id={id} aria-label="unit" value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock('@/components/common/LocationPicker', () => ({
  default: ({ value, onChange }) => (
    <>
      <input aria-label="district" value={value.district_id} onChange={(e) => onChange({ district_id: e.target.value, upazila_id: value.upazila_id })} />
      <input aria-label="upazila" value={value.upazila_id} onChange={(e) => onChange({ district_id: value.district_id, upazila_id: e.target.value })} />
    </>
  ),
}));
vi.mock('browser-image-compression', () => ({ default: vi.fn(async (file) => file) }));

vi.setConfig({ testTimeout: 20_000 });

const ok = (payload, status = 200) => HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const RULES = { max_bytes: 1000, max_count: 2, allowed_types: ['image/jpeg', 'image/png', 'image/webp'] };

function backend(extra = []) {
  server.use(
    http.get('*/api/v1/listing-upload-rules', () => ok(RULES)),
    http.get('*/api/v1/crops', () => ok({ items: [], pagination: {} })),
    http.get('*/api/v1/units', () => ok({ items: [{ id: 1, code: 'kg', name_bn: 'কেজি', name_en: 'kg' }] })),
    http.get('*/api/v1/districts', () => ok({ items: [] })),
    http.get('*/api/v1/districts/:id/upazilas', () => ok({ items: [] })),
    ...extra,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.FARMER } });
});

const wrap = (ui) => (
  <QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={['/farmer/listings/new']}>
      <Routes>
        <Route path="/farmer/listings/new" element={ui} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
);

async function fillStepOne(user) {
  await user.type(await screen.findByLabelText('crop'), '3');
  await user.type(screen.getByLabelText('Variety'), ' Diamond ');
  await user.click(screen.getByRole('button', { name: 'Next' }));
}

async function fillStepTwo(user) {
  await user.type(await screen.findByLabelText('unit'), '1');
  await user.type(screen.getByLabelText('Quantity for sale'), '120.5');
  await user.type(screen.getByLabelText('Smallest order'), '5');
  fireEvent.change(screen.getByLabelText('Harvest or available date'), { target: { value: '2026-12-20' } });
  await user.type(screen.getByLabelText('district'), '4');
  await user.type(screen.getByLabelText('upazila'), '27');
}

describe('create wizard', () => {
  it('makes the draft once, even when Next is double-clicked, and sends only what the validator takes', async () => {
    const bodies = [];
    backend([
      http.post('*/api/v1/listings', async ({ request }) => {
        bodies.push(await request.json());
        await new Promise((r) => setTimeout(r, 50));
        return ok({ id: 'l1', status: 'draft', masked_fields: [] }, 201);
      }),
    ]);
    const user = userEvent.setup();
    render(wrap(<NewListingPage />));
    await fillStepOne(user);
    await fillStepTwo(user);
    await user.dblClick(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText(/Add clear photos/);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual({
      crop_id: 3,
      unit_id: 1,
      district_id: 4,
      upazila_id: 27,
      available_quantity: '120.5',
      min_purchase_quantity: '5',
      availability_date: '2026-12-20',
      asking_price: null,
      variety: 'Diamond',
    });
  });

  it('does not leave step 1 without a crop', async () => {
    backend();
    const user = userEvent.setup();
    render(wrap(<NewListingPage />));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Fill in this field')).toBeInTheDocument();
    expect(screen.queryByLabelText('Quantity for sale')).not.toBeInTheDocument();
  });
});

describe('create body and schema', () => {
  const valid = {
    ...emptyListingForm,
    crop_id: '3',
    unit_id: '1',
    available_quantity: '10',
    min_purchase_quantity: '1',
    availability_date: '2026-12-20',
    district_id: '4',
    upazila_id: '27',
  };

  it('accepts a minimal form and leaves empty optional fields out', () => {
    expect(createListingSchema.safeParse(valid).success).toBe(true);
    const body = toCreateBody(valid);
    expect(Object.keys(body).sort()).toEqual(
      ['asking_price', 'availability_date', 'available_quantity', 'crop_id', 'district_id', 'min_purchase_quantity', 'unit_id', 'upazila_id'].sort(),
    );
  });

  it('refuses numbers and packaging the server would refuse', () => {
    for (const patch of [
      { available_quantity: '05' },
      { available_quantity: '1.2345' },
      { min_purchase_quantity: '0' },
      { asking_price: '10.999' },
      { asking_price: '0' },
      { farmer_grade: 'D' },
      { packaging: [{ packaging_type: 'sack', weight_kg: '' }] },
      { packaging: [{ packaging_type: 'drum', weight_kg: '5' }] },
    ]) {
      expect(createListingSchema.safeParse({ ...valid, ...patch }).success, JSON.stringify(patch)).toBe(false);
    }
  });
});

describe('ListingPhotoManager', () => {
  const file = (name, type, size) => new File([new Uint8Array(size)], name, { type });

  function setup() {
    const uploads = [];
    const onAdded = vi.fn();
    backend([
      http.post('*/api/v1/listings/l1/photos', async ({ request }) => {
        const form = await request.formData();
        uploads.push(form);
        return ok({ id: 'p1', url: 'https://img.test/p1.jpg', ai_result: 'mismatch' }, 201);
      }),
    ]);
    render(
      <QueryClientProvider client={queryClient}>
        <ListingPhotoManager listingId="l1" photos={[]} rules={RULES} onAdded={onAdded} onRemoved={vi.fn()} />
      </QueryClientProvider>,
    );
    return { uploads, onAdded, user: userEvent.setup({ applyAccept: false }) };
  }

  it('refuses a photo over the size limit before sending anything', async () => {
    const { uploads, user } = setup();
    await user.upload(screen.getByTestId('photo-gallery'), file('big.jpg', 'image/jpeg', 2000));
    expect(await screen.findByText(/still bigger than/)).toBeInTheDocument();
    expect(uploads).toHaveLength(0);
  });

  it('refuses a wrong file type before sending anything', async () => {
    const { uploads, user } = setup();
    await user.upload(screen.getByTestId('photo-gallery'), file('doc.pdf', 'application/pdf', 100));
    expect(await screen.findByText(/only JPEG, PNG or WebP/)).toBeInTheDocument();
    expect(uploads).toHaveLength(0);
  });

  it('sends a good photo with its source and time, and hands back the saved photo', async () => {
    const { uploads, onAdded, user } = setup();
    await user.upload(screen.getByTestId('photo-gallery'), file('ok.jpg', 'image/jpeg', 300));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', ai_result: 'mismatch' })));
    expect(uploads[0].get('capture_source')).toBe('gallery');
    expect(uploads[0].get('captured_at')).toMatch(/Z$/);
    expect(uploads[0].get('photo').name).toBe('ok.jpg');
  });

  it('refuses photos beyond the count limit', async () => {
    const { uploads, user } = setup();
    await user.upload(screen.getByTestId('photo-gallery'), [file('a.jpg', 'image/jpeg', 100), file('b.jpg', 'image/jpeg', 100), file('c.jpg', 'image/jpeg', 100)]);
    expect(await screen.findByText(/at most 2 files/)).toBeInTheDocument();
    await waitFor(() => expect(uploads).toHaveLength(2));
  });
});
