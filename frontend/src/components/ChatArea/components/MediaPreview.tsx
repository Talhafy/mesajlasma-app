import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../../../hooks/useDialogFocus';

interface MediaPreviewProps {
  url: string;
  kind: 'image' | 'video';
  name?: string;
  onClose: () => void;
}

export default function MediaPreview({ url, kind, name, onClose }: MediaPreviewProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true, onClose);
  const label = kind === 'video' ? 'Video önizleme' : 'Görsel önizleme';

  return createPortal(
    <div ref={dialogRef} className="lightbox-overlay" role="dialog" aria-modal="true" aria-label={label}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <button type="button" className="lightbox-close-btn" onClick={onClose} aria-label={`${label}yi kapat`} data-dialog-focus>
        ✕
      </button>
      {kind === 'video' ? (
        <video src={url} className="lightbox-img" controls playsInline autoPlay tabIndex={0} aria-label={name || label} />
      ) : (
        <img src={url} className="lightbox-img" alt={name || label} />
      )}
    </div>,
    document.body
  );
}
