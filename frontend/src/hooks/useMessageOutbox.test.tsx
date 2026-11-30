import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useMessageOutbox } from './useMessageOutbox';

const mocks = vi.hoisted(() => ({
  upload: vi.fn(), encryptFile: vi.fn(), encrypt: vi.fn(), deliver: vi.fn(), hydrate: vi.fn()
}));

vi.mock('../api/httpClient', () => ({ api: { post: mocks.upload } }));
vi.mock('../crypto/fileCrypto', () => ({ encryptAttachmentFile: mocks.encryptFile }));
vi.mock('../crypto/mlsClient', () => ({
  encryptOutgoingMessage: mocks.encrypt, deliverMlsMessage: mocks.deliver, decryptIncomingMessage: mocks.hydrate,
  messageDeliveryError: (_error: unknown, fallback: string) => fallback
}));

const user = { id: 'sender', username: 'Talha' };
const input = { conversationId: 'first-chat', participants: [user.id, 'recipient'], content: 'Merhaba' };
const delivered = { id: 'server-message', conversationId: input.conversationId, senderId: user.id, content: input.content };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.encrypt.mockResolvedValue({});
  mocks.hydrate.mockResolvedValue(delivered);
});

it('queues offline and resends a failed message with the original client id', async () => {
  const onDelivered = vi.fn();
  const hook = renderHook(({ connected }) => useMessageOutbox(user, connected, onDelivered), { initialProps: { connected: false } });
  act(() => hook.result.current.enqueue(input));
  const queued = hook.result.current.pending[0];
  expect(queued.deliveryStatus).toBe('queued');
  expect(mocks.deliver).not.toHaveBeenCalled();

  mocks.deliver.mockRejectedValueOnce(new Error('Connection interrupted')).mockResolvedValueOnce({ data: delivered });
  hook.rerender({ connected: true });
  await waitFor(() => expect(hook.result.current.pending[0].deliveryStatus).toBe('failed'));
  expect(hook.result.current.pending[0].deliveryError).toBe('Mesaj gönderilemedi.');
  await act(() => hook.result.current.retry(queued.clientId!));

  expect(mocks.deliver.mock.calls).toEqual([
    [user.id, input.conversationId, queued.clientId],
    [user.id, input.conversationId, queued.clientId]
  ]);
  expect(onDelivered).toHaveBeenCalledExactlyOnceWith(delivered);
  expect(hook.result.current.pending).toEqual([]);
});

it.each(['document', 'audio'] as const)('reuses the encrypted %s upload on delivery retry', async (fileType) => {
  const file = new File(['example'], 'original');
  const metadata = { originalFileName: file.name };
  mocks.encryptFile.mockResolvedValue({ encryptedFile: new File(['encrypted'], 'encrypted.enc'), metadata });
  mocks.upload.mockResolvedValue({ data: { fileKey: 'encrypted-file' } });
  mocks.deliver.mockRejectedValueOnce(new Error('Connection interrupted')).mockResolvedValueOnce({ data: delivered });
  const hook = renderHook(() => useMessageOutbox(user, true, vi.fn()));
  act(() => hook.result.current.enqueue({ ...input, file, fileType }));
  await waitFor(() => expect(hook.result.current.pending[0].deliveryStatus).toBe('failed'));
  const clientId = hook.result.current.pending[0].clientId!;
  await act(() => hook.result.current.retry(clientId));

  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.encrypt).toHaveBeenLastCalledWith(user.id, input.conversationId, input.participants, input.content, metadata,
    { clientId, delivery: { fileKey: 'encrypted-file', fileType, replyToId: undefined } });
  expect(hook.result.current.pending).toEqual([]);
});
