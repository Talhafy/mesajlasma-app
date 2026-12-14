import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import { api } from './api/httpClient';
import { refreshAccessSession } from './auth/tokenStore';
import { ConfirmProvider } from './context/ConfirmContext.tsx';
import type { Conversation, Message } from './types/chat';

vi.mock('./api/httpClient', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('./auth/tokenStore', () => ({
  getAccessSessionId: () => 'session', refreshAccessSession: vi.fn(), setAccessToken: vi.fn()
}));
vi.mock('./hooks/useSocketSession', () => {
  const onlineUserIds = new Set();
  const onlineUserIdsRef = { current: onlineUserIds };
  return { useSocketSession: () => ({ socket: null, socketConnectionStatus: 'disconnected', onlineUserIds, onlineUserIdsRef }) };
});
vi.mock('./crypto/vault', async (original) => ({
  ...await original<typeof import('./crypto/vault')>(),
  openDeviceVault: async () => true,
  getStoredDeviceIdentity: async () => ({ userId: 'me', deviceId: 'device', signaturePublicKeyBase64: 'key' }),
  getLocalConversationMedia: async () => ({ mediaMessages: [], linkItems: [] }),
  readGroupHistory: async () => null
}));
vi.mock('./crypto/accountHistory', async (original) => ({
  ...await original<typeof import('./crypto/accountHistory')>(),
  accountVaultMode: async () => 'unlock', resumeAccountVault: async () => true, approveDeviceWithAccountVault: vi.fn()
}));
vi.mock('./crypto/mlsClient', async (original) => ({
  ...await original<typeof import('./crypto/mlsClient')>(),
  decryptIncomingMessage: async (_: string, message: Message) => message,
  decryptMessageList: async (_: string, messages: Message[]) => messages,
  ensureDeviceRegistered: async () => null,
  startAutomaticHistoryRepair: vi.fn()
}));

const me = { id: 'me', username: 'Ben' };
const contact = { id: 'other', username: 'Deniz' };
const message: Message = { id: 'message', conversationId: 'direct', senderId: me.id, content: 'Merhaba' };
const direct: Conversation = { id: 'direct', isGroup: false, otherUser: contact, lastMessage: message };
const group: Conversation = { id: 'group', isGroup: true, name: 'Proje Grubu' };
const sharedMedia = '/conversations/direct/media';

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const responses: Record<string, unknown> = {
    '/user/me': me,
    '/users': [contact],
    '/conversations/groups': [group],
    '/conversations': [direct, group],
    '/unread-counts': {},
    '/conversations/direct/messages': [message],
    [sharedMedia]: { mediaMessages: [], linkItems: [] }
  };
  vi.mocked(api.get).mockImplementation(async (path) => ({ data: responses[path] ?? [] }));
  vi.mocked(api.post).mockImplementation(async () => ({ data: direct }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

const renderApp = () => render(<ConfirmProvider><App /></ConfirmProvider>);

it('offers account login and switches to registration by keyboard', async () => {
  vi.mocked(refreshAccessSession).mockRejectedValueOnce(new Error('signed out'));
  const user = userEvent.setup();
  renderApp();
  expect(await screen.findByLabelText('E-posta veya Kullanıcı Adı')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Google|Apple/ })).not.toBeInTheDocument();

  screen.getByRole('button', { name: 'Kayıt Olun' }).focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('heading', { name: 'Hesap Oluşturun' })).toBeInTheDocument();
  screen.getByRole('button', { name: 'Giriş Yapın' }).focus();
  await user.keyboard(' ');
  expect(screen.getByLabelText('E-posta veya Kullanıcı Adı')).toBeInTheDocument();
});

it('keeps a recording in its original chat and changes chats only after discarding it', async () => {
  const stopTrack = vi.fn();
  const stream = { getTracks: () => [{ stop: stopTrack }] };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => stream } });
  vi.stubGlobal('MediaRecorder', class {
    state = 'inactive';
    mimeType = 'audio/webm';
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    stream: MediaStream;
    constructor(stream: MediaStream) { this.stream = stream; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(['audio']) });
        this.onstop?.();
      });
    }
  });

  const user = userEvent.setup();
  const { container } = renderApp();
  await user.click(await screen.findByRole('button', { name: /Deniz.*Merhaba/ }));
  await user.click(await screen.findByRole('button', { name: 'Ses kaydı al' }));
  const sendRecording = await screen.findByRole('button', { name: 'Ses kaydını gönder' });
  const groupRow = screen.getByRole('button', { name: /Proje Grubu/ });
  await user.click(groupRow);
  let prompt = screen.getByRole('alertdialog', { name: 'Ses kaydı açık' });
  expect(groupRow).not.toHaveAttribute('aria-current');
  await user.click(within(prompt).getByRole('button', { name: 'Kayda dön' }));
  expect(sendRecording).toBeInTheDocument();
  expect(stopTrack).not.toHaveBeenCalled();
  await user.click(sendRecording);
  const queued = '[data-message-id^="pending-"]';
  await waitFor(() => expect(container.querySelectorAll(queued)).toHaveLength(1));
  await user.click(screen.getByRole('button', { name: 'Ses kaydı al' }));
  await screen.findByRole('button', { name: 'Ses kaydını gönder' });

  await user.click(groupRow);
  prompt = screen.getByRole('alertdialog', { name: 'Ses kaydı açık' });
  await user.click(within(prompt).getByRole('button', { name: 'Kaydı iptal et' }));
  expect(groupRow).toHaveAttribute('aria-current', 'true');
  expect(screen.queryByRole('button', { name: 'Ses kaydını gönder' })).not.toBeInTheDocument();
  expect(stopTrack).toHaveBeenCalledTimes(2);
  expect(container.querySelectorAll(queued)).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: /Deniz.*Merhaba/ }));
  expect(container.querySelectorAll(queued)).toHaveLength(1);
});

it('allows keyboard selection and sends only one group request until the server responds', async () => {
  let failRequest!: () => void;
  vi.mocked(api.post).mockImplementationOnce(() => new Promise((_, reject) => {
    failRequest = () => reject(new Error('offline'));
  })).mockResolvedValueOnce({ data: { ...group, id: 'new-group', name: 'Yeni Proje' } });
  const user = userEvent.setup();
  renderApp();
  await user.click(await screen.findByRole('button', { name: 'Sohbet listesi seçenekleri' }));
  await user.click(screen.getByRole('button', { name: /Yeni grup kur/ }));
  const dialog = screen.getByRole('dialog', { name: /Yeni Grup Oluştur/ });
  const name = within(dialog).getByRole('textbox', { name: 'Grup adı' });
  expect(name).toHaveFocus();
  await user.type(name, 'Yeni Proje');
  await user.tab();
  const member = within(dialog).getByRole('button', { name: 'Deniz' });
  expect(member).toHaveFocus();
  await user.keyboard(' ');
  expect(member).toHaveAttribute('aria-pressed', 'true');

  const create = within(dialog).getByRole('button', { name: 'Grubu Kur' });
  await user.dblClick(create);
  fireEvent.submit(name.closest('form')!);
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/conversations/group', { name: 'Yeni Proje', participantIds: ['other'] });
  expect(within(dialog).getByRole('button', { name: 'Grup oluşturuluyor…' })).toBeDisabled();
  await act(async () => failRequest());
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Grup oluşturulamadı');
  await user.click(within(dialog).getByRole('button', { name: 'Grubu Kur' }));
  expect(screen.queryByRole('dialog', { name: /Yeni Grup Oluştur/ })).not.toBeInTheDocument();
  expect(api.post).toHaveBeenCalledTimes(2);
});

it('shows media loading and failure separately from an empty result and retries the request', async () => {
  const get = vi.mocked(api.get);
  const getResponse = get.getMockImplementation()!;
  let rejectMedia!: () => void;
  get.mockImplementation((path) => path === sharedMedia ? new Promise((_, reject) => {
    rejectMedia = () => reject(new Error('offline'));
  }) : getResponse(path));

  const user = userEvent.setup();
  renderApp();
  await user.click(await screen.findByRole('button', { name: /Deniz.*Merhaba/ }));
  await screen.findByText('Merhaba', { selector: '.message-text-content' });
  await user.click(screen.getByRole('button', { name: 'Sohbet bilgisi' }));
  expect(screen.getByRole('status')).toHaveTextContent('Paylaşılan içerik yükleniyor');
  expect(screen.queryByText('Henüz fotoğraf veya video paylaşılmadı.')).not.toBeInTheDocument();
  await act(async () => rejectMedia());
  expect(screen.getByRole('alert')).toHaveTextContent('Paylaşılan içerik yüklenemedi');
  expect(screen.queryByText('Henüz fotoğraf veya video paylaşılmadı.')).not.toBeInTheDocument();

  get.mockImplementation(getResponse);
  await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
  expect(await screen.findByText('Henüz fotoğraf veya video paylaşılmadı.')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
