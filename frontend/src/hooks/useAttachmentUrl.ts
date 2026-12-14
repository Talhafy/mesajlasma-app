import { useEffect, useState } from 'react';
import { decryptAttachmentToBlobUrl, openGroupAttachment } from '../crypto/fileCrypto';
import type { Message } from '../types/chat';

export function useAttachmentUrl(userId: string, message?: Message) {
  const [resolved, setResolved] = useState<{ message: Message; userId: string; url: string } | null>(null);

  useEffect(() => {
    if (!message) return;
    const { fileUrl, encryptedFileMetadata, archivedFileAvailable, expiresAt } = message;
    const fromArchive = !fileUrl && archivedFileAvailable;
    const cache = !fromArchive && !expiresAt;
    const source = fromArchive ? openGroupAttachment(userId, message)
      : fileUrl && encryptedFileMetadata ? decryptAttachmentToBlobUrl(fileUrl, encryptedFileMetadata, cache)
      : null;
    if (!source) return;

    let cancelled = false;
    let ownedUrl: string | null = null;
    void source.then((url) => {
      if (!url) return;
      if (!cache) {
        if (cancelled) URL.revokeObjectURL(url);
        else ownedUrl = url;
      }
      if (!cancelled) setResolved({ message, userId, url });
    }).catch(() => {
      if (!cancelled) setResolved(null);
    });

    return () => {
      cancelled = true;
      if (ownedUrl) URL.revokeObjectURL(ownedUrl);
    };
  }, [message, userId]);

  if (resolved && resolved.message === message && resolved.userId === userId) return resolved.url;
  return message?.encryptedFileMetadata ? undefined : message?.fileUrl;
}
