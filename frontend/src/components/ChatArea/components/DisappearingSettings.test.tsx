import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import DisappearingSettings from './DisappearingSettings';

it('shows the current duration, keeps a failed change open and saves a retry', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  const close = vi.fn();
  render(<DisappearingSettings value={86400} save={save} close={close} />);
  expect(screen.getByRole('radio', { name: '24 saat' })).toBeChecked();
  const option = screen.getByRole('radio', { name: '90 gün' });
  fireEvent.click(option);
  expect(await screen.findByRole('alert')).toHaveTextContent('Süre kaydedilemedi');
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(option);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(save).toHaveBeenLastCalledWith(7776000);
});
