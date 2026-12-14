import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { decryptAttachmentToBlobUrl } from '../../../crypto/fileCrypto';
import type { Message } from '../../../types/chat';
import ConversationAttachment from './ConversationAttachment';

vi.mock('../../../crypto/fileCrypto', () => ({
  decryptAttachmentToBlobUrl: vi.fn(),
  openGroupAttachment: vi.fn()
}));

const photo: Message = {
  id: 'photo', conversationId: 'chat', senderId: 'sender', content: '',
  fileKey: 'encrypted-photo', fileUrl: 'https://files.example/photo', fileType: 'image', fileName: 'foto.jpg',
  encryptedFileMetadata: '{"mimeType":"image/jpeg"}'
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it('shows a decrypted photo and keeps the link to its message', async () => {
  vi.mocked(decryptAttachmentToBlobUrl).mockResolvedValue('blob:photo');
  const scrollToMessage = vi.fn();
  render(<ConversationAttachment message={photo} userId="user" scrollToMessage={scrollToMessage} />);

  const thumbnail = await screen.findByRole('button', { name: 'foto.jpg önizlemesini aç' });
  expect(thumbnail.querySelector('img')).toHaveAttribute('src', 'blob:photo');
  expect(decryptAttachmentToBlobUrl).toHaveBeenCalledWith(photo.fileUrl, photo.encryptedFileMetadata, true);

  thumbnail.focus();
  fireEvent.click(thumbnail);
  const preview = screen.getByRole('dialog', { name: 'Görsel önizleme' });
  expect(within(preview).getByRole('img', { name: 'foto.jpg' })).toHaveAttribute('src', 'blob:photo');
  fireEvent.keyDown(within(preview).getByRole('button', { name: 'Görsel önizlemeyi kapat' }), { key: 'Escape' });
  expect(preview).not.toBeInTheDocument();
  expect(thumbnail).toHaveFocus();

  fireEvent.click(screen.getByRole('button', { name: 'Mesaja git' }));
  expect(scrollToMessage).toHaveBeenCalledWith(photo.id);
});

it('opens an encrypted legacy video in a player and releases an expiring file on removal', async () => {
  vi.mocked(decryptAttachmentToBlobUrl).mockResolvedValue('blob:video');
  const objectUrl = vi.stubGlobal('URL', Object.assign(class extends URL {}, { revokeObjectURL: vi.fn() }));
  const video: Message = {
    ...photo, id: 'video', fileType: 'audio', fileName: 'video.mp4', encryptedFileMetadata: '{"mimeType":"video/mp4"}',
    expiresAt: '2099-01-01T00:00:00Z'
  };
  try {
    const scrollToMessage = vi.fn();
    const { rerender, unmount } = render(<ConversationAttachment message={video} userId="user" scrollToMessage={scrollToMessage} />);
    const thumbnail = await screen.findByRole('button', { name: 'video.mp4 önizlemesini aç' });
    expect(thumbnail.querySelector('video')).toHaveAttribute('src', 'blob:video#t=0.001');
    expect(decryptAttachmentToBlobUrl).toHaveBeenCalledWith(video.fileUrl, video.encryptedFileMetadata, false);

    fireEvent.click(thumbnail);
    const preview = screen.getByRole('dialog', { name: 'Video önizleme' });
    const player = within(preview).getByLabelText('video.mp4');
    expect(player).toHaveAttribute('src', 'blob:video');
    expect(player).toHaveAttribute('controls');

    rerender(<ConversationAttachment message={{ ...video, fileUrl: 'https://files.example/refreshed' }} userId="user" scrollToMessage={scrollToMessage} />);
    expect(player).toBeInTheDocument();
    expect(decryptAttachmentToBlobUrl).toHaveBeenCalledTimes(1);

    unmount();
    expect(preview).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video');
  } finally {
    objectUrl.unstubAllGlobals();
  }
});

it('offers the message link if an attachment cannot be decrypted', async () => {
  vi.mocked(decryptAttachmentToBlobUrl).mockRejectedValue(new Error('expired URL'));
  const scrollToMessage = vi.fn();
  render(<ConversationAttachment message={photo} userId="user" scrollToMessage={scrollToMessage} />);

  const fallback = await screen.findByRole('button', { name: 'Dosyanın mesajına git' });
  expect(fallback.querySelector('img')).not.toBeInTheDocument();
  fireEvent.click(fallback);
  expect(scrollToMessage).toHaveBeenCalledWith(photo.id);
});
