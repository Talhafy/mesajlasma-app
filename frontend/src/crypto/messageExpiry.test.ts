import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api/httpClient';
import {
  cacheDecryptedMessage, clearMemoryVaultForTests, exportVaultHistory, finishQueuedMlsDelivery, getCachedDecryptedMessage,
  getCachedOutgoingPlaintextByCiphertext, readQueuedMlsDelivery, saveConversationMlsState,
  getLocalConversationMedia, importVaultHistory, readGroupAttachment, readGroupHistory,
  saveGroupAttachment, saveGroupHistory, searchLocalMessages, sweepVaultExpiry, type VaultMessageEntry
} from './vault';

vi.mock('../api/httpClient', () => ({ api: { post: vi.fn() } }));

const userId = 'user';
const conversationId = 'group';
const createdAt = '2026-01-01T10:00:00.000Z';
const expiresAt = '2026-01-02T10:00:00.000Z';
const permanent = { id: 'permanent', conversationId, senderId: userId, content: 'Kalıcı', protocolVersion: 0, createdAt };
const timed = { ...permanent, id: 'timed', content: 'Toplantı https://example.org', fileKey: 'agenda', expiresAt };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(createdAt)); });
afterEach(() => { clearMemoryVaultForTests(); vi.useRealTimers(); vi.resetAllMocks(); });

it('expires at the deadline across search, media, replies and archived files, while preserving permanent messages', async () => {
  await cacheDecryptedMessage(userId, permanent);
  await cacheDecryptedMessage(userId, timed);
  await saveGroupAttachment(userId, conversationId, timed.fileKey, Uint8Array.of(3), 'image/png');
  await saveGroupHistory(userId, conversationId, { leftAt: createdAt, messages: [timed, { ...permanent, replyTo: timed }] });
  expect(await searchLocalMessages(userId, 'toplantı')).toHaveLength(1);
  expect((await getLocalConversationMedia(userId, conversationId)).linkItems).toHaveLength(1);
  expect((await exportVaultHistory(userId)).messages.map((msg) => msg.id)).toEqual([permanent.id]);

  vi.setSystemTime(new Date(expiresAt));
  await sweepVaultExpiry(userId);
  expect(await getCachedDecryptedMessage(userId, timed.id)).toBeNull();
  expect(await searchLocalMessages(userId, 'toplantı')).toEqual([]);
  expect(await getLocalConversationMedia(userId, conversationId)).toEqual({ mediaMessages: [], linkItems: [] });
  expect((await readGroupHistory(userId, conversationId))?.messages).toEqual([permanent]);
  expect(await readGroupAttachment(userId, conversationId, timed.fileKey)).toBeNull();
  expect((await searchLocalMessages(userId, 'kalıcı'))[0]?.id).toBe(permanent.id);
});

it('checks legacy backups against the signed-in account and restores only confirmed permanent messages', async () => {
  const entries: VaultMessageEntry[] = [permanent, { ...timed, expiresAt: undefined }, { ...permanent, id: 'gone' }];
  const snapshot = { schemaVersion: 1 as const, exportedAt: createdAt, userId, conversationStates: [], messages: entries };
  const messages = [{ id: permanent.id, expiresAt: null }, { id: timed.id, expiresAt }];
  vi.mocked(api.post).mockResolvedValueOnce({ data: { userId: 'different-user', messages } })
    .mockResolvedValueOnce({ data: { userId, messages } });
  await expect(importVaultHistory(userId, snapshot)).rejects.toThrow();
  expect(await searchLocalMessages(userId, 'kalıcı')).toEqual([]);
  expect((await importVaultHistory(userId, snapshot)).importedMessages).toBe(1);
  expect((await exportVaultHistory(userId)).messages.map((msg) => msg.id)).toEqual([permanent.id]);
});

it('moves an acknowledged timed send out of both temporary plaintext stores and applies its server deadline', async () => {
  const item = { conversationId, clientId: 'send', epoch: 1, senderDeviceId: 'desktop', content: timed.content, ciphertext: 'encrypted' };
  await saveConversationMlsState(userId, {
    conversationId, groupId: conversationId, currentEpoch: 1, epochSecrets: {}, ratchetTree: [], updatedAt: createdAt
  }, { outgoing: item });
  await finishQueuedMlsDelivery(userId, item, { ...timed, ciphertext: item.ciphertext, clientId: item.clientId });
  expect(await readQueuedMlsDelivery(userId, conversationId, item.clientId)).toBeNull();
  expect(await getCachedOutgoingPlaintextByCiphertext(userId, item.ciphertext)).toBeNull();
  expect(await getCachedDecryptedMessage(userId, timed.id)).toMatchObject({ content: item.content, expiresAt });
  vi.setSystemTime(new Date(expiresAt));
  expect(await getCachedDecryptedMessage(userId, timed.id)).toBeNull();
});
