import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/httpClient';
import { encryptAttachmentFile } from '../crypto/fileCrypto';
import { decryptIncomingMessage, deliverMlsMessage, encryptOutgoingMessage, messageDeliveryError } from '../crypto/mlsClient';
import type { Message, User } from '../types/chat';

type FileType = 'image' | 'video' | 'audio' | 'document';
type OutgoingMessage = {
  conversationId: string;
  participants: string[];
  content: string;
  replyTo?: Message;
  file?: File;
  fileType?: FileType;
};
type QueueEntry = {
  input: OutgoingMessage;
  message: Message;
  uploaded?: { fileKey: string; metadata: Awaited<ReturnType<typeof encryptAttachmentFile>>['metadata'] };
};

export function useMessageOutbox(user: User, connected: boolean, onDelivered: (message: Message) => void) {
  const entries = useRef(new Map<string, QueueEntry>());
  const [pending, setPending] = useState<Message[]>([]);
  const [uploads, setUploads] = useState<Record<string, number>>({});
  const refreshPending = useCallback(() => setPending(Array.from(entries.current.values(), ({ message }) => message)), []);
  const onDeliveredRef = useRef(onDelivered);
  useEffect(() => { onDeliveredRef.current = onDelivered; }, [onDelivered]);
  useEffect(() => () => { entries.current.clear(); }, []);

  const send = useCallback(async (clientId: string) => {
    const entry = entries.current.get(clientId);
    if (!entry || entry.message.deliveryStatus === 'sending') return;
    entry.message = { ...entry.message, deliveryStatus: connected ? 'sending' : 'queued', deliveryError: undefined };
    refreshPending();
    if (!connected) return;

    const { conversationId, participants, content, file, fileType, replyTo } = entry.input;
    const isCurrent = () => entries.current.get(clientId) === entry;
    try {
      if (file && !entry.uploaded) {
        setUploads((previous) => ({ ...previous, [clientId]: 0 }));
        const { encryptedFile, metadata } = await encryptAttachmentFile(file);
        if (!isCurrent()) return;
        const form = new FormData();
        form.append('file', encryptedFile);
        const { data } = await api.post<{ fileKey: string }>('/upload', form, {
          onUploadProgress: ({ loaded, total }) => {
            if (isCurrent() && total) setUploads((previous) => ({ ...previous, [clientId]: Math.round(loaded * 100 / total) }));
          }
        });
        entry.uploaded = { fileKey: data.fileKey, metadata };
      }
      if (!isCurrent()) return;
      const envelope = await encryptOutgoingMessage(user.id, conversationId, participants, content, entry.uploaded?.metadata, {
        clientId,
        delivery: { fileKey: entry.uploaded?.fileKey, fileType, replyToId: replyTo?.id }
      });
      if (!isCurrent()) return;
      if (!envelope) throw new Error('Mesaj şifrelenemedi.');

      const { data } = await deliverMlsMessage(user.id, conversationId, clientId);
      const message = await decryptIncomingMessage(user.id, data).catch(() => data);
      if (!isCurrent()) return;
      entries.current.delete(clientId);
      onDeliveredRef.current(message);
    } catch (error) {
      if (!isCurrent()) return;
      entry.message = {
        ...entry.message,
        deliveryStatus: 'failed',
        deliveryError: messageDeliveryError(error, fileType === 'audio' ? 'Sesli mesaj gönderilemedi.' : file ? 'Dosya gönderilemedi.' : 'Mesaj gönderilemedi.')
      };
    } finally {
      setUploads((previous) => {
        if (!(clientId in previous)) return previous;
        const next = { ...previous };
        delete next[clientId];
        return next;
      });
      refreshPending();
    }
  }, [connected, refreshPending, user.id]);

  useEffect(() => {
    if (!connected) return;
    for (const message of pending) {
      if (message.deliveryStatus === 'queued' && message.clientId) void send(message.clientId);
    }
  }, [connected, pending, send]);

  const enqueue = (input: OutgoingMessage) => {
    const clientId = crypto.randomUUID();
    entries.current.set(clientId, {
      input,
      message: {
        id: `pending-${clientId}`,
        clientId,
        conversationId: input.conversationId,
        senderId: user.id,
        sender: { username: user.username },
        content: input.content,
        createdAt: new Date().toISOString(),
        replyToId: input.replyTo?.id,
        replyTo: input.replyTo,
        fileName: input.file?.name,
        fileType: input.fileType,
        deliveryStatus: 'queued'
      }
    });
    refreshPending();
  };

  return { enqueue, retry: send, pending, uploads };
}
