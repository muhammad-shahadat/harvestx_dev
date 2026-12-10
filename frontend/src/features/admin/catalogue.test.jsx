import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import SettingChangeDialog from '@/features/admin/components/SettingChangeDialog';
import PolicyFormDialog from '@/features/admin/components/PolicyFormDialog';
import AdminCropsPage from '@/features/admin/pages/AdminCropsPage';
import { settingChangeSchema, settingValueFromForm, emptySettingForm } from '@/features/admin/settingRules';
import { policySchema, savePatch, unitSchema } from '@/features/admin/catalogueSchemas';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });

vi.setConfig({ testTimeout: 20_000 });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  // jsdom has no matchMedia; report a desktop screen.
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.ADMIN } });
});

function wrap(ui) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('setting rules', () => {
  const form = (changes) => ({ ...emptySettingForm, ...changes });

  it('needs a reason', () => {
    const schema = settingChangeSchema('payment_period_hours');
    const result = schema.safeParse(form({ value: '48' }));
    expect(result.success).toBe(false);
    expect(result.error.issues.map((i) => i.path[0])).toEqual(['reason']);
    expect(schema.safeParse(form({ value: '48', reason: 'Longer for rural buyers' })).success).toBe(true);
  });

  it('refuses a value outside the range of that setting', () => {
    const schema = settingChangeSchema('payment_period_hours');
    expect(schema.safeParse(form({ value: '0', reason: 'x' })).success).toBe(false);
    expect(schema.safeParse(form({ value: '721', reason: 'x' })).success).toBe(false);
    expect(schema.safeParse(form({ value: '1.5', reason: 'x' })).success).toBe(false);
  });

  it('builds the value the server expects for each kind of setting', () => {
    expect(settingValueFromForm('platform_charge', form({ mode: 'flat', amount: '25.50' }))).toEqual({ mode: 'flat', amount: '25.50' });
    expect(settingValueFromForm('platform_charge', form({ mode: 'percent', rate: '0.02' }))).toEqual({ mode: 'percent', rate: '0.02' });
    expect(settingValueFromForm('platform_charge', form({ mode: 'percent', rate: '2' }))).toBeUndefined();
    expect(settingValueFromForm('image_allowed_types', form({ types: ['image/webp', 'image/png'] }))).toEqual(['image/png', 'image/webp']);
    expect(settingValueFromForm('image_allowed_types', form({ types: [] }))).toBeUndefined();
    expect(settingValueFromForm('savings.harvestx_commission_pct', form({ value: '' }))).toBeNull();
    expect(settingValueFromForm('commission_rate', form({ value: '' }))).toBeUndefined();
  });
});

describe('catalogue schemas', () => {
  it('policy needs both languages', () => {
    expect(policySchema.safeParse({ kind: 'cancellation', body_bn: 'লেখা', body_en: '' }).success).toBe(false);
    expect(policySchema.safeParse({ kind: 'cancellation', body_bn: '', body_en: 'Text' }).success).toBe(false);
    expect(policySchema.safeParse({ kind: 'cancellation', body_bn: 'লেখা', body_en: 'Text' }).success).toBe(true);
  });

  it('unit code is checked only when adding', () => {
    const base = { name_bn: 'মণ', name_en: 'Maund', kg_equivalent: '40', is_active: true };
    expect(unitSchema(true).safeParse({ ...base, code: 'Maund' }).success).toBe(false);
    expect(unitSchema(true).safeParse({ ...base, code: 'maund' }).success).toBe(true);
    expect(unitSchema(false).safeParse({ ...base, code: 'whatever' }).success).toBe(true);
  });

  it('sends nothing when nothing changed, and only the changed fields otherwise', async () => {
    const mutation = { mutateAsync: vi.fn().mockResolvedValue({}) };
    const record = { id: 3, name_bn: 'ধান', name_en: 'Rice', is_active: true };
    await savePatch(mutation, record, { name_bn: 'ধান', name_en: 'Rice', is_active: true }, ['name_bn', 'name_en', 'is_active']);
    expect(mutation.mutateAsync).not.toHaveBeenCalled();
    await savePatch(mutation, record, { name_bn: 'ধান', name_en: 'Paddy', is_active: true }, ['name_bn', 'name_en', 'is_active'], { attach: { reason: 'typo' } });
    expect(mutation.mutateAsync).toHaveBeenCalledWith({ id: 3, name_en: 'Paddy', reason: 'typo' });
  });
});

describe('setting change dialog', () => {
  const setting = { key: 'payment_period_hours', value: '24', version: 2, effective_from: '2026-01-01T00:00:00Z' };

  it('does not send without a reason, then sends the value and the reason', async () => {
    const bodies = [];
    server.use(
      http.post('*/api/v1/admin/business-settings/payment_period_hours/versions', async ({ request }) => {
        bodies.push(await request.json());
        return ok({});
      }),
    );
    const user = userEvent.setup();
    const onClose = vi.fn();
    wrap(<SettingChangeDialog setting={setting} onClose={onClose} />);

    const dialog = await screen.findByRole('dialog');
    const value = within(dialog).getByLabelText('New value');
    await user.clear(value);
    await user.type(value, '48');
    await user.click(within(dialog).getByRole('button', { name: 'Change' }));
    expect(await within(dialog).findByText('Fill in this field')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('Reason'), 'Rural buyers need more time');
    await user.click(within(dialog).getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(bodies).toEqual([{ value: '48', reason: 'Rural buyers need more time' }]));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe('policy form', () => {
  it('needs both languages before it publishes', async () => {
    const bodies = [];
    server.use(
      http.post('*/api/v1/admin/policies', async ({ request }) => {
        bodies.push(await request.json());
        return ok({ id: 'p', kind: 'cancellation', version: 3 });
      }),
    );
    const user = userEvent.setup();
    wrap(<PolicyFormDialog kind="cancellation" current={null} onClose={() => {}} />);

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('বাংলা'), 'বাতিলের নিয়ম');
    await user.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(await within(dialog).findByText('Write the text in this language too')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('English'), 'Cancellation rules');
    await user.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(bodies).toEqual([{ kind: 'cancellation', body_bn: 'বাতিলের নিয়ম', body_en: 'Cancellation rules' }]));
  });
});

describe('crops page', () => {
  it('lists crops with inactive ones and adds a crop from the sheet', async () => {
    let query;
    const bodies = [];
    server.use(
      http.get('*/api/v1/crops', ({ request }) => {
        query = new URL(request.url).searchParams;
        return ok({
          items: [{ id: 1, name_bn: 'ধান', name_en: 'Rice', is_active: false, aliases: [{ id: 7, alias: 'Paddy', lang: 'en' }] }],
          pagination: { page: 1, limit: 20, total: 1, total_pages: 1 },
        });
      }),
      http.post('*/api/v1/admin/crops', async ({ request }) => {
        bodies.push(await request.json());
        return ok({ id: 2 });
      }),
    );
    const user = userEvent.setup();
    wrap(<AdminCropsPage />);

    expect(await screen.findByText('Rice')).toBeInTheDocument();
    expect(query.get('include_inactive')).toBe('true');
    expect(screen.getAllByText('Inactive').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Add crop' }));
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByLabelText('Name in Bengali'), 'গম');
    await user.type(within(sheet).getByLabelText('Name in English'), 'Wheat');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(bodies).toEqual([{ name_bn: 'গম', name_en: 'Wheat' }]));
  });
});
