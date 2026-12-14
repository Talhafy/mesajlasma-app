import { useEffect, useRef, useState } from 'react';
import { useAttachmentUrl } from '../../../hooks/useAttachmentUrl';
import type { Message } from '../../../types/chat';
import { isVideoMessage } from '../chatTimeline';
import MediaPreview from './MediaPreview';

interface ConversationAttachmentProps {
  message: Message;
  userId: string;
  scrollToMessage: (messageId: string) => void;
}

export default function ConversationAttachment({ message, userId, scrollToMessage }: ConversationAttachmentProps) {
  const isVideo = isVideoMessage(message);
  const isImage = message.fileType?.startsWith('image');
  const isVisual = isImage || isVideo;
  const name = message.fileName || (isImage ? 'Görsel' : isVideo ? 'Video' : 'Dosya');
  const thumbnailRef = useRef<HTMLButtonElement>(null);
  const [shouldLoad, setShouldLoad] = useState(typeof IntersectionObserver === 'undefined');
  const [failedUrl, setFailedUrl] = useState<string>();
  const [previewMessage, setPreviewMessage] = useState<Message | null>(null);
  const mediaUrl = useAttachmentUrl(userId, isVisual && shouldLoad ? previewMessage ?? message : undefined);
  const previewUrl = mediaUrl !== failedUrl ? mediaUrl : undefined;
  const documentUrl = !isVisual && !message.encryptedFileMetadata ? message.fileUrl : undefined;

  useEffect(() => {
    const thumbnail = thumbnailRef.current;
    if (!isVisual || shouldLoad || !thumbnail) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setShouldLoad(true);
    }, { rootMargin: '160px' });
    observer.observe(thumbnail);
    return () => observer.disconnect();
  }, [isVisual, shouldLoad]);

  const openAttachment = () => {
    if (previewUrl) setPreviewMessage(message);
    else if (documentUrl) window.open(documentUrl, '_blank', 'noopener,noreferrer');
    else scrollToMessage(message.id);
  };

  return (
    <div className="conversation-attachment">
      <button ref={thumbnailRef} type="button"
        className={`conversation-attachment-thumbnail${isVisual ? ' conversation-attachment-visual' : ''}`}
        aria-label={previewUrl ? `${name} önizlemesini aç` : documentUrl ? `${name} dosyasını aç` : 'Dosyanın mesajına git'}
        onClick={openAttachment}>
        {previewUrl && isVideo ? (
          <>
            <video src={`${previewUrl.split('#', 1)[0]}#t=0.001`} muted playsInline preload="metadata"
              aria-hidden="true" onError={() => setFailedUrl(previewUrl)} />
            <span className="conversation-attachment-play" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
            </span>
          </>
        ) : previewUrl && isImage ? (
          <img src={previewUrl} alt="" onError={() => setFailedUrl(previewUrl)} />
        ) : (
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
        )}
      </button>
      <div className="conversation-attachment-details">
        <div className="conversation-attachment-name">{name}</div>
        <button type="button" className="conversation-attachment-jump" onClick={() => scrollToMessage(message.id)}>
          Mesaja git
        </button>
      </div>
      {previewMessage && previewUrl && (
        <MediaPreview url={previewUrl} kind={isVideo ? 'video' : 'image'} name={name} onClose={() => setPreviewMessage(null)} />
      )}
    </div>
  );
}
