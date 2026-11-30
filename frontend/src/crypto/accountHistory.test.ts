import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Message } from '../types/chat';
import { bytesToBase64, clearMemoryVaultForTests, saveDeviceIdentity, type StoredMlsDelivery } from './vault';
import {
  createAccountHistoryDelivery, openAccountHistory, prepareAccountHistoryPasswordChange, queueAccountHistoryMessage,
  receiveAccountHistoryCopies, recoverAccountHistoryMessage, recoverDeliveredHistoryMessage, registerHistoryDevice, syncAccountHistoryBeforeLogout, syncAuthoredHistory
} from './accountHistory';
import {
  approveDeviceWithAccountVault, generateAccountVaultRecoveryCode, recoverAccountVault, rememberAccountVault,
  resumeAccountVault, setupAccountVault, unlockAccountVault, updateVaultAccessFromDevice
} from './accountHistory';
import { computeSha256Hex } from './fileCrypto';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('../api/httpClient', () => ({ api }));

const password = 'Bilinen1!';
const recipient = 'recipient';
const keyEndpoint = '/mls/account-history/key';
const controllers: AbortController[] = [];
let enrolled: Record<string, unknown>;

const open = (userId: string, password?: string) => {
  const controller = new AbortController();
  controllers.push(controller);
  return openAccountHistory(userId, password, controller.signal);
};

const clearDevice = () => {
  for (const controller of controllers.splice(0)) controller.abort();
  clearMemoryVaultForTests();
};

beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockResolvedValue({ data: { key: null } });
  api.post.mockImplementation(async (_url: string, { password: _, ...wrapped }) => {
    enrolled = { ...wrapped, revision: 1 };
    return { data: { key: enrolled } };
  });
});
afterEach(clearDevice);

it('opens the same vault on a fresh device with its independent passphrase and signs the new device approval', async () => {
  const phrase = 'Ayri kasa parolasi 82';
  const primary = new AbortController();
  controllers.push(primary);
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  const sign = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, data as BufferSource));
  const second = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  const secondPublic = bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', second.publicKey)));
  const signDevice = vi.fn(async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.sign('Ed25519', second.privateKey, bytes as BufferSource)));
  const approve = (signal: AbortSignal) => approveDeviceWithAccountVault(recipient, 'browser-session', 'second-device', secondPublic, signDevice, signal);
  api.post.mockImplementation(async (url: string, body: Record<string, unknown>) => {
    if (url.endsWith('/vault')) {
      enrolled = { ...body, vaultApproval: body.authority, revision: 1 };
      return { data: { key: enrolled } };
    }
    if (url.endsWith('/device-challenge')) return { data: { bound: false, challenge: 'server-challenge' } };
    return { data: { approved: true } };
  });
  await setupAccountVault(recipient, phrase, '', 'primary', sign, primary.signal);
  expect(JSON.stringify(api.post.mock.calls[0][1])).not.toContain(phrase);
  clearDevice();
  api.get.mockResolvedValue({ data: { key: enrolled } });
  const secondary = new AbortController();
  controllers.push(secondary);
  await expect(unlockAccountVault(recipient, password, secondary.signal)).rejects.toBeDefined();
  await expect(approve(secondary.signal)).rejects.toBeDefined();
  const revision = await unlockAccountVault(recipient, phrase, secondary.signal);
  await rememberAccountVault(recipient, 'browser-session', 'second-device', revision);
  secondary.abort();
  const reloaded = new AbortController();
  controllers.push(reloaded);
  await expect(resumeAccountVault(recipient, 'another-session', 'second-device', reloaded.signal)).resolves.toBe(false);
  await expect(resumeAccountVault(recipient, 'browser-session', 'another-device', reloaded.signal)).resolves.toBe(false);
  await expect(resumeAccountVault(recipient, 'browser-session', 'second-device', reloaded.signal)).resolves.toBe(true);
  await approve(reloaded.signal);
  const request = api.post.mock.calls.at(-1)?.[1];
  const authority = enrolled.vaultApproval as { publicKey: string };
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(authority.publicKey), (character) => character.charCodeAt(0)), 'Ed25519', false, ['verify']);
  await expect(crypto.subtle.verify('Ed25519', key, Uint8Array.from(atob(request.signature), (character) => character.charCodeAt(0)),
    new TextEncoder().encode(JSON.stringify(['account-vault-device-v1', recipient, 'second-device', secondPublic])))).resolves.toBe(true);
  expect(request.challenge).toBe('server-challenge');
  await expect(crypto.subtle.verify('Ed25519', second.publicKey, Uint8Array.from(atob(request.deviceProof), (c) => c.charCodeAt(0)),
    new TextEncoder().encode(JSON.stringify(['device-session-v1', recipient, 'browser-session', 'second-device', request.challenge])))).resolves.toBe(true);
  api.post.mockResolvedValueOnce({ data: { bound: true } });
  await approve(reloaded.signal);
  expect(signDevice).toHaveBeenCalledTimes(1);
  expect(await prepareAccountHistoryPasswordChange(recipient, password, 'Yeni123!')).toBeUndefined();
});

it('keeps message history after open-device password change and code recovery on a fresh device', async () => {
  const original = 'Eski kasa parolası 85';
  const devicePassword = 'Açık cihazdan yeni parola 75';
  const finalPassword = 'Kurtarılmış kasa parolası 95';
  const firstCode = generateAccountVaultRecoveryCode();
  const activeCode = generateAccountVaultRecoveryCode();
  const replacementCode = generateAccountVaultRecoveryCode();
  const issuer = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair;
  const sign = async (data: Uint8Array) =>
    new Uint8Array(await crypto.subtle.sign('Ed25519', issuer.privateKey, data as BufferSource));
  const first = new AbortController();
  controllers.push(first);
  api.get.mockImplementation(async () => ({ data: { key: enrolled ?? null } }));
  api.post.mockImplementationOnce(async (_url, { authority, recovery, ...envelope }) => {
    enrolled = { ...envelope, vaultApproval: authority, vaultRecovery: recovery, revision: 1 };
  });
  api.get.mockResolvedValueOnce({ data: { key: null } });
  await setupAccountVault(recipient, original, '', 'device', sign, first.signal, firstCode);
  expect(JSON.stringify(api.post.mock.calls[0][1])).not.toContain(firstCode);
  await unlockAccountVault(recipient, original, first.signal);

  const message: Message = { id: 'recovered', conversationId: 'group', ciphertext: 'original', senderId: 'sender', senderDeviceId: 'origin', content: '' };
  queueAccountHistoryMessage(recipient, {
    ...message, ciphertext: 'original', content: 'Kurtarılan mesaj', encryptedFileMetadata: null
  });
  api.put.mockResolvedValueOnce({ data: { accepted: [] } });
  await syncAccountHistoryBeforeLogout(recipient);
  const [copy] = api.put.mock.calls[0][1].entries;

  api.put.mockImplementation(async (_url, { password: envelope, recovery, revision }) => {
    enrolled = { ...enrolled, ...envelope, ...(recovery && { vaultRecovery: recovery }), revision: revision + 1 };
  });
  await updateVaultAccessFromDevice(recipient, 'device', sign, { passphrase: devicePassword });
  await updateVaultAccessFromDevice(recipient, 'device', sign, { recoveryCode: activeCode });
  clearDevice();

  const fresh = new AbortController();
  controllers.push(fresh);
  await expect(unlockAccountVault(recipient, original, fresh.signal)).rejects.toBeDefined();
  await unlockAccountVault(recipient, devicePassword, fresh.signal);
  clearDevice();

  const recovered = new AbortController();
  controllers.push(recovered);
  const updatesBeforeRecovery = api.put.mock.calls.length;
  await expect(recoverAccountVault(recipient, firstCode, finalPassword, replacementCode, recovered.signal)).rejects.toThrow('Kurtarma kodu kasayı açamadı');
  expect(api.put).toHaveBeenCalledTimes(updatesBeforeRecovery);
  await recoverAccountVault(recipient, activeCode, finalPassword, replacementCode, recovered.signal);
  const request = JSON.stringify(api.put.mock.lastCall?.[1]);
  for (const secret of [activeCode, finalPassword, replacementCode]) expect(request).not.toContain(secret);
  await expect(recoverAccountVault(recipient, activeCode, finalPassword, firstCode, recovered.signal)).rejects.toThrow('Kurtarma kodu kasayı açamadı');
  await expect(unlockAccountVault(recipient, devicePassword, recovered.signal)).rejects.toBeDefined();
  await unlockAccountVault(recipient, finalPassword, recovered.signal);
  await expect(recoverAccountHistoryMessage(recipient, { ...message, accountHistoryCopy: copy })).resolves.toMatchObject({ content: 'Kurtarılan mesaj' });
});

it('decrypts a message delivered while the recipient was offline after logging in on a fresh device', async () => {
  expect(await open(recipient, password)).toBe(true);
  clearDevice();

  const device = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  const signer = bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', device.publicKey)));
  const root = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  const rootKey = bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', root.publicKey)));
  const certificate = bytesToBase64(new Uint8Array(await crypto.subtle.sign('Ed25519', root.privateKey,
    new TextEncoder().encode(JSON.stringify(['account-vault-authority-v1', recipient, 'root', enrolled.publicKey, rootKey])))));
  const senderDevice = { id: 'device', userId: 'sender', signaturePublicKey: signer, revokedAt: null as string | null };
  const directory = { devices: [senderDevice,
    { id: 'root', userId: recipient, signaturePublicKey: rootKey }], vaultAuthorities: [
    { userId: recipient, issuerId: 'root', publicKey: rootKey, historyPublicKey: enrolled.publicKey, signature: certificate }
  ] };
  let recipientKey = 'uncertified';
  api.get.mockImplementation(async (url: string, config) => {
    if (url === keyEndpoint) return { data: { key: enrolled } };
    if (url.endsWith('/devices')) return { data: { ...directory, userIds: config.params.messageId ? ['sender'] : [recipient] } };
    return { data: { recipients: [{ userId: recipient, publicKey: recipientKey }] } };
  });
  const item: StoredMlsDelivery = { ciphertext: 'mls ciphertext', content: 'Çevrimdışıyken gelen mesaj', conversationId: 'group',
    clientId: 'client', epoch: 3, senderDeviceId: 'device' };
  const send = () => createAccountHistoryDelivery('sender', item, async (data) =>
    new Uint8Array(await crypto.subtle.sign('Ed25519', device.privateKey, data as BufferSource)));
  await expect(send()).rejects.toThrow('doğrulanamadı');
  recipientKey = enrolled.publicKey as string;
  directory.vaultAuthorities[0].signature = 'invalid';
  await expect(send()).rejects.toThrow('doğrulanamadı');
  directory.vaultAuthorities[0].signature = certificate;
  const delivery = await send();
  const version = await computeSha256Hex(new TextEncoder().encode(item.ciphertext));
  expect(JSON.stringify(delivery)).not.toContain(item.content);
  expect(delivery?.keys[recipient]).toHaveLength(344);
  const message: Message = { ...item, id: 'message', senderId: 'sender', content: '', encryptedFileMetadata: null,
    historyDelivery: { ...delivery, deviceKeys: undefined, signer, target: item.clientId, version } };

  expect(await recoverDeliveredHistoryMessage(recipient, message)).toBeNull();
  const updated = await prepareAccountHistoryPasswordChange(recipient, password, 'YeniParola1!');
  enrolled = { ...enrolled, ...updated, revision: 2 };
  await expect(open(recipient, password)).rejects.toBeDefined();
  expect(await open(recipient, 'YeniParola1!')).toBe(true);
  const forgedSignature = bytesToBase64(new Uint8Array(await crypto.subtle.sign('Ed25519', root.privateKey,
    new TextEncoder().encode(JSON.stringify(['account-history-delivery-v1', 'group', 'sender', item.clientId, version, delivery.iv, delivery.payload])))));
  await expect(recoverDeliveredHistoryMessage(recipient, { ...message,
    historyDelivery: { ...message.historyDelivery!, signer: rootKey, signature: forgedSignature } })).resolves.toBeNull();
  await expect(recoverDeliveredHistoryMessage(recipient, message)).resolves.toMatchObject({ content: item.content });
  senderDevice.revokedAt = new Date().toISOString();
  await expect(recoverDeliveredHistoryMessage(recipient, message)).resolves.toBeNull();
  senderDevice.revokedAt = null;
  await expect(recoverDeliveredHistoryMessage(recipient, { ...message, ciphertext: 'changed' })).resolves.toBeNull();
  await expect(recoverDeliveredHistoryMessage(recipient, { ...message, clientId: 'different-client' })).resolves.toBeNull();
  await expect(recoverDeliveredHistoryMessage('someone-else', message)).resolves.toBeNull();
});

it('does not retry throttled history uploads before the server allows another request', async () => {
  expect(await open(recipient, password)).toBe(true);
  queueAccountHistoryMessage(recipient, { id: 'queued', conversationId: 'group', ciphertext: 'ciphertext', content: 'queued', senderId: 'sender', senderDeviceId: 'origin' });
  api.put.mockRejectedValueOnce({ response: { status: 429, headers: { 'retry-after': '90' } } });
  await syncAccountHistoryBeforeLogout(recipient);
  await syncAccountHistoryBeforeLogout(recipient);
  expect(api.put).toHaveBeenCalledTimes(1);
});

it('syncs readable old messages as encrypted account copies bound to their message ID and version', async () => {
  expect(await open(recipient, password)).toBe(true);
  const message: Message = { id: 'old-id', conversationId: 'group', ciphertext: 'older MLS envelope', senderId: 'sender', senderDeviceId: 'origin', content: '' };
  const content = 'Daha önce okunan mesaj';
  api.put.mockImplementation(async (_url: string, { entries }) => ({ data: { accepted: entries } }));
  queueAccountHistoryMessage(recipient, { ...message, ciphertext: message.ciphertext!, content, encryptedFileMetadata: null });
  await syncAccountHistoryBeforeLogout(recipient);
  const [upload] = api.put.mock.calls[0][1].entries;
  expect(JSON.stringify(upload)).not.toContain(content);
  clearDevice();

  api.get.mockResolvedValue({ data: { key: enrolled } });
  expect(await open(recipient, password)).toBe(true);
  await expect(recoverAccountHistoryMessage(recipient, { ...message, accountHistoryCopy: upload })).resolves.toMatchObject({ content });
  receiveAccountHistoryCopies(recipient, [upload]);
  await expect(recoverAccountHistoryMessage(recipient, message)).resolves.toMatchObject({ content });
  await expect(recoverAccountHistoryMessage(recipient, { ...message, senderId: 'other-sender' })).resolves.toBeNull();
  await expect(recoverAccountHistoryMessage(recipient, { ...message, id: 'other-id', accountHistoryCopy: upload })).resolves.toBeNull();
});

it('repairs an old message on an existing device session without an account password or an MLS epoch key', async () => {
  const sender = 'sender';
  const receivingDevice = 'existing-receiving-device';
  const senderDevice = 'original-device';
  const controller = new AbortController();
  controllers.push(controller);
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  const signer = bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const sign = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, data as BufferSource));
  await saveDeviceIdentity({ userId: recipient, deviceId: receivingDevice, deviceName: '', signaturePublicKeyBase64: '',
    signaturePrivateKeyPkcs8Base64: '', initPublicKeyBase64: '', initPrivateKeyPkcs8Base64: '', credentialJson: '', safetyFingerprint: '', createdAt: '' });
  api.put.mockResolvedValue({ data: {} });
  expect(await open(recipient)).toBe(false);
  await registerHistoryDevice(recipient, receivingDevice, sign, controller.signal);
  const { publicKey, signature } = api.put.mock.calls[0][1];
  expect(api.put.mock.calls[0][1]).not.toHaveProperty('privateKey');

  const old: Message = { id: 'legacy-message', content: '', conversationId: 'group', senderId: sender, senderDeviceId: senderDevice,
    ciphertext: 'older-version', protocolVersion: 1 };
  const keyRecipient = { userId: recipient, deviceId: receivingDevice, publicKey, signature };
  api.get.mockImplementation(async (url: string) => url.endsWith('/devices') ? { data: { userIds: [recipient, sender],
    devices: [{ id: receivingDevice, userId: recipient, signaturePublicKey: signer }, { id: senderDevice, userId: sender, signaturePublicKey: signer }] } } :
    { data: { items: [{ ...old, recipients: [], devices: [keyRecipient] }], nextCursor: null } });
  await expect(createAccountHistoryDelivery(sender, { ...old, senderDeviceId: senderDevice, clientId: old.id, ciphertext: old.ciphertext!, epoch: 1,
    encryptedFileMetadata: null }, sign, { id: old.id, recipients: [], devices: [{ ...keyRecipient, signature: 'invalid' }] })).rejects.toThrow('doğrulanamadı');
  await syncAuthoredHistory(sender, senderDevice, sign, async (message) => ({ ...message, content: 'Eski grup mesajı' }), controller.signal);
  const { delivery, version } = api.put.mock.calls[1][1];
  const repaired: Message = { ...old, historyDelivery: { ...delivery, version, target: old.id, signer,
    deviceKeys: { [receivingDevice]: { userId: recipient, key: delivery.deviceKeys[receivingDevice] } } } };
  await expect(recoverDeliveredHistoryMessage(recipient, repaired)).resolves.toMatchObject({ content: 'Eski grup mesajı' });
  await expect(recoverDeliveredHistoryMessage(sender, repaired)).resolves.toBeNull();
});
