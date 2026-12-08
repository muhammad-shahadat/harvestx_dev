import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from '@/i18n';
import FileUploader from '@/components/common/FileUploader';
import { APPLICATION_FILE_RULES } from '@/lib/files';

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

function Harness({ initial = [], maxCount = 1, onChange = () => {} }) {
  const [items, setItems] = useState(initial);
  return (
    <FileUploader
      label="Card front"
      {...APPLICATION_FILE_RULES}
      maxCount={maxCount}
      items={items}
      onChange={(next) => {
        setItems(next);
        onChange(next);
      }}
    />
  );
}

const file = (name, type, size = 10) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

describe('FileUploader', () => {
  it('refuses a file of the wrong type and says why', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    // applyAccept is off: the test sends the file straight to the input, as a drop would.
    await userEvent.setup({ applyAccept: false }).upload(screen.getByLabelText(/Card front/), file('card.pdf', 'application/pdf'));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('card.pdf');
    expect(screen.getByRole('alert')).toHaveTextContent(/JPEG, PNG or WebP/);
  });

  it('refuses a file that is too big', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.upload(screen.getByLabelText(/Card front/), file('big.jpg', 'image/jpeg', 6 * 1024 * 1024));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/too big/);
  });

  it('adds a good file, shows it, and removes it again', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.upload(screen.getByLabelText(/Card front/), file('front.jpg', 'image/jpeg'));
    expect(screen.getByText('front.jpg')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Remove front.jpg/ }));
    expect(screen.queryByText('front.jpg')).not.toBeInTheDocument();
  });

  it('stops at the maximum count', async () => {
    const user = userEvent.setup();
    render(<Harness maxCount={2} />);
    await user.upload(screen.getByLabelText(/Card front/), [
      file('a.jpg', 'image/jpeg'),
      file('b.jpg', 'image/jpeg'),
      file('c.jpg', 'image/jpeg'),
    ]);
    expect(screen.getByText('a.jpg')).toBeInTheDocument();
    expect(screen.getByText('b.jpg')).toBeInTheDocument();
    expect(screen.queryByText('c.jpg')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/at most 2/);
  });

  it('shows a progress bar for a file that is uploading, and retry for one that failed', async () => {
    const onRetry = vi.fn();
    const items = [
      { id: '1', file: file('up.jpg', 'image/jpeg'), status: 'uploading', progress: 40, error: null },
      { id: '2', file: file('bad.jpg', 'image/jpeg'), status: 'error', progress: 0, error: 'The file is bad' },
    ];
    render(
      <FileUploader label="Docs" {...APPLICATION_FILE_RULES} maxCount={3} items={items} onChange={() => {}} onRetry={onRetry} />,
    );
    const bar = screen.getByRole('progressbar', { name: /Sending up.jpg/ });
    expect(bar).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByText('The file is bad')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Try bad.jpg again/ }));
    expect(onRetry).toHaveBeenCalledWith(items[1]);
  });
});
