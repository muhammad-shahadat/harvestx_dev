import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import i18n from '@/i18n';
import DataTable from '@/components/common/DataTable';
import Pagination from '@/components/common/Pagination';
import ConfirmDialog from '@/components/common/ConfirmDialog';

function mockMatchMedia(matches) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
});
afterEach(() => {
  delete window.matchMedia;
});

const columns = [
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'qty', header: 'Quantity' },
];
const data = [
  { id: '1', name: 'Rice', qty: '10' },
  { id: '2', name: 'Potato', qty: '20' },
];

describe('DataTable', () => {
  it('is a table from md up', () => {
    mockMatchMedia(true);
    render(<DataTable columns={columns} data={data} getRowId={(r) => r.id} />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3); // header + 2
  });

  it('turns into cards below md', () => {
    mockMatchMedia(false);
    render(<DataTable columns={columns} data={data} getRowId={(r) => r.id} />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('Name')).toBeInTheDocument();
    expect(within(cards[0]).getByText('Rice')).toBeInTheDocument();
  });

  it('shows the empty state when there are no rows', () => {
    mockMatchMedia(true);
    render(<DataTable columns={columns} data={[]} />);
    expect(screen.getByText(i18n.t('common.empty'))).toBeInTheDocument();
  });
});

describe('Pagination', () => {
  function Url() {
    const { search } = useLocation();
    return <p data-testid="url">{search}</p>;
  }

  it('writes page to the URL and keeps other filters', async () => {
    render(
      <MemoryRouter initialEntries={['/?status=live']}>
        <Pagination pagination={{ page: 1, limit: 20, total: 45, total_pages: 3 }} />
        <Url />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: new RegExp(i18n.t('common.next')) }));
    expect(screen.getByTestId('url')).toHaveTextContent('status=live');
    expect(screen.getByTestId('url')).toHaveTextContent('page=2');
  });

  it('removes page when going back to the first page', async () => {
    render(
      <MemoryRouter initialEntries={['/?page=2']}>
        <Pagination pagination={{ page: 2, limit: 20, total: 45, total_pages: 3 }} />
        <Url />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: new RegExp(i18n.t('common.previous')) }));
    expect(screen.getByTestId('url')).toBeEmptyDOMElement();
  });
});

describe('ConfirmDialog', () => {
  it('confirms at once when no reason is required', async () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog open onOpenChange={() => {}} title="Accept?" onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole('button', { name: i18n.t('common.confirm') }));
    expect(onConfirm).toHaveBeenCalledWith(undefined);
  });

  it('needs the reason before it can confirm, then passes it on', async () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog open onOpenChange={() => {}} title="Reject?" requireReason onConfirm={onConfirm} />);
    const confirm = screen.getByRole('button', { name: i18n.t('common.confirm') });
    expect(confirm).toBeDisabled();

    await userEvent.click(screen.getByLabelText(i18n.t('common.reason')));
    await userEvent.paste('   ');
    expect(confirm).toBeDisabled();

    await userEvent.click(screen.getByLabelText(i18n.t('common.reason')));
    await userEvent.paste('Wrong crop');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith('Wrong crop');
  });
});
