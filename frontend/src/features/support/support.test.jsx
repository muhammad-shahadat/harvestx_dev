import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';
import { TooltipProvider } from '@/components/ui/tooltip';
import NewSupportRequestPage from '@/features/support/pages/NewSupportRequestPage';
import SupportDetailPage from '@/features/support/pages/SupportDetailPage';
import { linkId, supportReplySchema, supportRequestSchema } from '@/features/support/schemas';

const ok = (payload, status = 200) =>
  HttpResponse.json({ success: true, message: 'ok', payload }, { status });

const request = (extra = {}) => ({
  id: 'r1',
  subject: 'Payment problem',
  status: 'waiting_on_user',
  order_id: null,
  order_number: null,
  conversation_id: null,
  created_at: '2030-01-10T05:00:00Z',
  updated_at: '2030-01-10T06:00:00Z',
  messages: [
    { id: '1', is_staff: false, body: 'I paid twice', created_at: '2030-01-10T05:00:00Z', attachments: [] },
    { id: '2', is_staff: true, body: 'We are checking it', created_at: '2030-01-10T06:00:00Z', attachments: [] },
  ],
  ...extra,
});

function renderAt(path) {
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/support/new" element={<NewSupportRequestPage />} />
            <Route path="/support/:id" element={<SupportDetailPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.BUYER } });
});

describe('the new request schema', () => {
  it('needs a subject and a message', () => {
    expect(supportRequestSchema.safeParse({ subject: '', body: '' }).success).toBe(false);
    expect(supportRequestSchema.safeParse({ subject: ' ', body: 'Help' }).success).toBe(false);
    expect(supportRequestSchema.safeParse({ subject: 'Hi', body: 'Help' }).success).toBe(true);
  });

  it('keeps to the server limits', () => {
    expect(supportRequestSchema.safeParse({ subject: 'a'.repeat(151), body: 'x' }).success).toBe(false);
    expect(supportRequestSchema.safeParse({ subject: 'a'.repeat(150), body: 'x'.repeat(2000) }).success).toBe(true);
    expect(supportReplySchema.safeParse({ body: 'x'.repeat(2001) }).success).toBe(false);
  });

  it('only passes link ids that look like ids', () => {
    expect(linkId('0b9c1f4e-5d6a-4b7c-8d9e-0f1a2b3c4d5e')).toBe('0b9c1f4e-5d6a-4b7c-8d9e-0f1a2b3c4d5e');
    expect(linkId('not-an-id')).toBeNull();
    expect(linkId(null)).toBeNull();
  });
});

describe('the new request page', () => {
  it('sends the subject, the message and the linked order', async () => {
    const orderId = '0b9c1f4e-5d6a-4b7c-8d9e-0f1a2b3c4d5e';
    const sent = {};
    server.use(
      http.post('*/api/v1/support-requests', async ({ request: req }) => {
        const form = await req.formData();
        sent.subject = form.get('subject');
        sent.body = form.get('body');
        sent.order = form.get('order_id');
        return ok(request(), 201);
      }),
      http.get('*/api/v1/support-requests/r1', () => ok(request())),
    );
    const user = userEvent.setup();
    renderAt(`/support/new?order=${orderId}`);

    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findAllByText('Fill in this field')).toHaveLength(2);
    expect(sent.subject).toBeUndefined();

    await user.type(screen.getByLabelText('Subject'), ' Payment problem ');
    await user.type(screen.getByLabelText('What do you need help with?'), 'I paid twice');
    await user.click(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText('We are checking it')).toBeInTheDocument();
    expect(sent).toEqual({ subject: 'Payment problem', body: 'I paid twice', order: orderId });
  });
});

describe('the request page', () => {
  it('marks a staff message with the staff label and your own as "You"', async () => {
    server.use(http.get('*/api/v1/support-requests/r1', () => ok(request())));
    renderAt('/support/r1');

    const staff = (await screen.findByText('We are checking it')).closest('li');
    expect(staff).toHaveTextContent('HarvestX support');
    expect(staff).toHaveAttribute('data-staff', 'true');
    const mine = screen.getByText('I paid twice').closest('li');
    expect(mine).toHaveTextContent('You');
    expect(mine).not.toHaveTextContent('HarvestX support');
    expect(screen.getByLabelText('Your message')).toBeInTheDocument();
  });

  it('has no reply box once the request is closed', async () => {
    server.use(http.get('*/api/v1/support-requests/r1', () => ok(request({ status: 'closed' }))));
    renderAt('/support/r1');
    expect(await screen.findByText(/This request is closed/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Your message')).not.toBeInTheDocument();
  });

  it('says not found for someone else\'s request', async () => {
    server.use(
      http.get('*/api/v1/support-requests/r1', () =>
        HttpResponse.json(
          { success: false, code: 'SUPPORT_REQUEST_NOT_FOUND', message: 'Support request not found', errors: [] },
          { status: 404 },
        ),
      ),
    );
    renderAt('/support/r1');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByLabelText('Your message')).not.toBeInTheDocument();
  });
});
