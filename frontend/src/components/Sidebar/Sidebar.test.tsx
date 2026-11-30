import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import Sidebar from './Sidebar';
import { searchLocalMessages } from '../../crypto/vault';

vi.mock('../../crypto/mlsClient', () => ({ decryptMessageList: vi.fn() }));
vi.mock('../../crypto/vault', () => ({ searchLocalMessages: vi.fn() }));

const other = { id: 'other', username: 'Deniz' };
const props = () => ({
  currentUser: { id: 'user', username: 'Talha' },
  conversationList: [],
  conversationListStatus: 'loading',
  usersList: [other],
  activeConversation: null,
  selectedUser: null,
  unreadCounts: {},
  startChat: vi.fn(),
  startGroupChat: vi.fn(),
  setIsGroupModalOpen: vi.fn(),
  setIsSettingsOpen: vi.fn(),
  isDarkMode: false,
  setIsDarkMode: vi.fn(),
  socketConnectionStatus: 'connected',
  onReconnectRealtime: vi.fn(),
  onRetryConversations: vi.fn(),
  typingByConversation: {},
  callHistory: [],
  onRedial: vi.fn(),
  onViewOwnAvatar: vi.fn()
} satisfies ComponentProps<typeof Sidebar>);

it('shows loading instead of an empty list and offers a first chat by keyboard', async () => {
  const options = props();
  const user = userEvent.setup();
  const { rerender } = render(<Sidebar {...options} />);
  expect(screen.getByRole('status', { name: 'Sohbetler yükleniyor' })).toBeInTheDocument();
  expect(screen.queryByText('Henüz sohbet yok.')).not.toBeInTheDocument();

  rerender(<Sidebar {...options} conversationListStatus="ready" />);
  expect(screen.getByText('Henüz sohbet yok.')).toBeInTheDocument();
  screen.getByRole('button', { name: 'Sohbet başlat' }).focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('heading', { name: 'Kişiler' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Yeni grup kur' })).not.toBeInTheDocument();
  screen.getByRole('button', { name: /Deniz/ }).focus();
  await user.keyboard('{Enter}');
  expect(options.startChat).toHaveBeenCalledExactlyOnceWith(other);
});

it('opens the group creator from the chat options menu', async () => {
  const options = props();
  const user = userEvent.setup();
  render(<Sidebar {...options} conversationListStatus="ready" />);
  const menu = screen.getByRole('button', { name: 'Sohbet listesi seçenekleri' });
  menu.focus();
  await user.keyboard('{Enter}');
  expect(menu).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: /Yıldızlı mesajlar/ })).toBeInTheDocument();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Yeni grup kur' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(options.setIsGroupModalOpen).toHaveBeenCalledExactlyOnceWith(true);
  expect(menu).toHaveAttribute('aria-expanded', 'false');
});

it('switches between all chats and unread direct and group chats', async () => {
  const options = props();
  const user = userEvent.setup();
  const direct = {
    id: 'chat', isGroup: false, otherUser: other,
    lastMessage: { id: 'message', conversationId: 'chat', senderId: other.id, content: 'Merhaba' }
  };
  const readGroup = { id: 'read-group', isGroup: true, name: 'Arkadaşlar' };
  const unreadGroup = { id: 'unread-group', isGroup: true, name: 'Proje ekibi' };
  const { rerender } = render(<Sidebar {...options} conversationListStatus="ready"
    conversationList={[direct, readGroup, unreadGroup]} unreadCounts={{ [other.id]: 1, [unreadGroup.id]: 2 }} />);
  const all = screen.getByRole('button', { name: 'Tümü' });
  const unread = screen.getByRole('button', { name: 'Okunmamışlar' });
  expect(all).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: /Arkadaşlar/ })).toBeInTheDocument();

  await user.click(unread);
  expect(unread).toHaveAttribute('aria-pressed', 'true');
  expect(all).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByRole('button', { name: /Arkadaşlar/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Deniz/ }));
  await user.click(screen.getByRole('button', { name: /Proje ekibi/ }));
  expect(options.startChat).toHaveBeenCalledExactlyOnceWith(other);
  expect(options.startGroupChat).toHaveBeenCalledExactlyOnceWith(unreadGroup);

  rerender(<Sidebar {...options} conversationListStatus="ready" conversationList={[direct, readGroup, unreadGroup]} />);
  expect(screen.getByText('Okunmamış sohbet yok.')).toBeInTheDocument();
  await user.click(all);
  expect(all).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: /Arkadaşlar/ })).toBeInTheDocument();
});

it('keeps an existing conversation available when refresh fails', () => {
  const options = props();
  render(<Sidebar {...options} conversationListStatus="error" conversationList={[{
    id: 'chat', isGroup: false, otherUser: other,
    lastMessage: { id: 'message', conversationId: 'chat', senderId: other.id, content: 'Merhaba' }
  }]} />);
  expect(screen.getByRole('status')).toHaveTextContent('Sohbetler yüklenemedi');
  expect(screen.getByRole('button', { name: /Deniz/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
  expect(options.onRetryConversations).toHaveBeenCalledOnce();
});

it('removes a timed hit from an open search when its deadline arrives', async () => {
  vi.useFakeTimers();
  try {
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 2_000).toISOString();
    vi.mocked(searchLocalMessages).mockResolvedValueOnce([{
      id: 'message', conversationId: 'chat', senderId: other.id, content: 'Toplantı', createdAt, expiresAt, protocolVersion: 2
    }]);
    render(<Sidebar {...props()} conversationListStatus="ready" conversationList={[{ id: 'chat', isGroup: false, otherUser: other }]} />);
    const search = screen.getByPlaceholderText('Ara veya sohbet başlat');
    fireEvent.change(search, { target: { value: 'Toplantı' } });
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(screen.getByText('Toplantı')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1850));
    expect(search).toHaveValue('Toplantı');
    expect(screen.queryByText('Toplantı')).not.toBeInTheDocument();
    expect(screen.getByText('Mesaj bulunamadı.')).toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});
