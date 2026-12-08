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
import EditListingPage from '@/features/listings/pages/EditListingPage';
import ListingPhotoManager from '@/features/listings/components/ListingPhotoManager';
import { toEditBodies, toEditForm } from '@/features/listings/schemas';

vi.mock('@/components/common/CropPicker', () => ({
  default: ({ id, value, onChange }) => <input id={id} aria-label="crop" value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock('@/components/common/LocationPicker', () => ({
  default: ({ value }) => <input aria-label="place" value={`${value.district_id}/${value.upazila_id}`} readOnly />,
}));
vi.mock('browser-image-compression', () => ({ default: vi.fn(async (file) => file) }));

vi.setConfig({ testTimeout: 20_000 });

const ok = (payload, status = 200) => HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const RULES = { max_bytes: 1000, max_count: 5, allowed_types: ['image/jpeg'] };
const photo = (id, position, extra = {}) => ({ id, position, url: `https://img.test/${id}.jpg`, ai_result: 'match', ...extra });

const revision = (status, photos = [photo('p1', 1), photo('p2', 2)]) => ({
  id: 'r1',
  status,
  crop_id: 3,
  crop_name_bn: 'আলু',
  crop_name_en: 'Potato',
  variety: 'Diamond',
  description: 'Fresh',
  district_id: 4,
  upazila_id: 27,
  pickup_area: null,
  packaging: [],
  photos,
});

const listing = (latestStatus = 'draft') => ({
  id: 'l1',
  status: 'live',
  unit_id: 1,
  unit_name_bn: 'কেজি',
  unit_name_en: 'kg',
  available_quantity: '100',
  min_purchase_quantity: '5',
  availability_date: '2026-12-20',
  asking_price: '40',
  farmer_grade: 'A',
  live_revision: revision('live'),
  latest_revision: revision(latestStatus),
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.FARMER } });
});

const wrap = (ui) => (
  <QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={['/farmer/listings/l1/edit']}>
      <Routes>
        <Route path="/farmer/listings/:id/edit" element={ui} />
        <Route path="/farmer/listings/l1" element={<p>detail page</p>} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
);

describe('edit bodies', () => {
  it('holds only the fields that changed, split by what needs review', () => {
    const initial = toEditForm(listing());
    expect(toEditBodies(initial, initial)).toEqual({ operational: null, content: null });
    const { operational, content } = toEditBodies(initial, { ...initial, asking_price: '45', variety: ' Cardinal ', district_id: '5' });
    expect(operational).toEqual({ asking_price: '45' });
    expect(content).toEqual({ variety: 'Cardinal', district_id: 5, upazila_id: 27 });
  });
});

describe('edit page', () => {
  function backend(latestStatus, extra = []) {
    server.use(
      http.get('*/api/v1/farmers/me/listings/l1', () => ok(listing(latestStatus))),
      http.get('*/api/v1/listing-upload-rules', () => ok(RULES)),
      ...extra,
    );
  }

  it('sends only the changed immediate fields to PATCH /listings/:id and nothing to the content endpoint', async () => {
    const bodies = [];
    let contentCalls = 0;
    backend('draft', [
      http.patch('*/api/v1/listings/l1', async ({ request }) => {
        bodies.push(await request.json());
        return ok(listing());
      }),
      http.patch('*/api/v1/listings/l1/content', () => {
        contentCalls += 1;
        return ok(listing());
      }),
    ]);
    const user = userEvent.setup();
    render(wrap(<EditListingPage />));
    const price = await screen.findByLabelText(/Asking price/);
    await user.clear(price);
    await user.type(price, '45');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ asking_price: '45' });
    expect(contentCalls).toBe(0);
  });

  it('shows the needs-review notice and submits the draft', async () => {
    let submitted = 0;
    backend('draft', [
      http.post('*/api/v1/listings/l1/submit', () => {
        submitted += 1;
        return ok(listing('pending'));
      }),
    ]);
    const user = userEvent.setup();
    render(wrap(<EditListingPage />));
    expect(await screen.findByText('These changes are not live yet')).toBeInTheDocument();
    expect(screen.getByText(/live version stays visible/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send for review' }));
    expect(await screen.findByText('detail page')).toBeInTheDocument();
    expect(submitted).toBe(1);
  });

  it('asks to save a changed review field before it can be sent', async () => {
    backend('approved');
    const user = userEvent.setup();
    render(wrap(<EditListingPage />));
    const variety = await screen.findByLabelText('Variety');
    expect(screen.getByText('Nothing is waiting for review.')).toBeInTheDocument();
    await user.type(variety, 'x');
    expect(await screen.findByText('These changes are not live yet')).toBeInTheDocument();
    expect(screen.getByText(/Save your changes first/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send for review' })).toBeDisabled();
  });
});

describe('ListingPhotoManager tools', () => {
  function Harness({ initial, onReordered = vi.fn(), onChanged = vi.fn() }) {
    return (
      <QueryClientProvider client={queryClient}>
        <ListingPhotoManager listingId="l1" photos={initial} rules={RULES} onAdded={vi.fn()} onRemoved={vi.fn()} onChanged={onChanged} onReordered={onReordered} canReorder />
      </QueryClientProvider>
    );
  }

  it('sends the new order when a photo is dragged, and puts the old one back if the server refuses', async () => {
    const orders = [];
    server.use(
      http.put('*/api/v1/listings/l1/photos/order', async ({ request }) => {
        orders.push((await request.json()).photo_ids);
        return HttpResponse.json({ success: false, code: 'NO_DRAFT_REVISION', message: 'Only the photos of a draft can be reordered' }, { status: 409 });
      }),
    );
    const onReordered = vi.fn();
    const initial = [photo('p1', 1), photo('p2', 2)];
    render(<Harness initial={initial} onReordered={onReordered} />);
    fireEvent.dragStart(screen.getByTestId('photo-p2'));
    fireEvent.drop(screen.getByTestId('photo-p1'));
    await waitFor(() => expect(orders).toEqual([['p2', 'p1']]));
    expect(onReordered).toHaveBeenNthCalledWith(1, [expect.objectContaining({ id: 'p2' }), expect.objectContaining({ id: 'p1' })]);
    await waitFor(() => expect(onReordered).toHaveBeenNthCalledWith(2, initial));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('moves a photo with the arrow button', async () => {
    const orders = [];
    server.use(
      http.put('*/api/v1/listings/l1/photos/order', async ({ request }) => {
        orders.push((await request.json()).photo_ids);
        return ok({});
      }),
    );
    render(<Harness initial={[photo('p1', 1), photo('p2', 2)]} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Move photo 1 later' }));
    await waitFor(() => expect(orders).toEqual([['p2', 'p1']]));
  });

  it('rechecks a failed check and sends a mismatch to review', async () => {
    const calls = [];
    server.use(
      http.post('*/api/v1/listings/l1/photos/pf/recheck', () => {
        calls.push('recheck');
        return ok(photo('pf', 1, { ai_result: 'match' }));
      }),
      http.post('*/api/v1/listings/l1/photos/pm/send-to-review', () => {
        calls.push('review');
        return ok(photo('pm', 2, { ai_result: 'mismatch', farmer_sent_to_review: true }));
      }),
    );
    const onChanged = vi.fn();
    render(<Harness initial={[photo('pf', 1, { ai_result: 'failed' }), photo('pm', 2, { ai_result: 'mismatch' })]} onChanged={onChanged} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    await user.click(screen.getByRole('button', { name: 'Send to review' }));
    await waitFor(() => expect(calls).toEqual(['recheck', 'review']));
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: 'pf', ai_result: 'match' }));
  });
});
