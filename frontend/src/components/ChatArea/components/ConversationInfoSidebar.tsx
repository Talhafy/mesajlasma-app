/**
 * ============================================================================
 * SOHBET DETAY VE MEDYA YAN PANELİ (ConversationInfoSidebar Component)
 * ============================================================================
 * 
 * Bu bileşen, aktif sohbetin veya grubun detaylarını, medya galericisini,
 * paylaşılan bağlantıları ve yıldızlı mesajları gösteren
 * sağ yan paneldir.
 * 
 * TAB SEKMELERİ:
 * 1. 'media'     -> Paylaşılan fotoğraflar, videolar ve belgeler galerisi.
 * 2. 'links'     -> Sohbet içinde paylaşılan tüm web bağlantıları (URL'ler).
 * 4. 'starred'   -> Kullanıcının favorilere eklediği (yıldızladığı) mesajlar.
 */

import { useEffect, useRef, useState } from 'react';
import type { User, Conversation, Message } from '../../../types/chat';
import AvatarViewerModal from '../../Modals/AvatarViewerModal';
import { getMessagePreview, isVideoMessage } from '../chatTimeline';
import { useDialogFocus } from '../../../hooks/useDialogFocus';

interface ConversationInfoSidebarProps {
  isConversationInfoOpen: boolean;
  setIsConversationInfoOpen: (val: boolean) => void;
  activeConversation: Conversation | null;
  chatPartner: User | undefined;
  partnerStatus: string;
  openGroupSettings: () => void;
  handleBlockToggle: () => void;
  isBlockedLocally: boolean;
  mediaMessages: Message[];
  linkItems: Array<{ messageId: string; url: string }>;
  conversationStarredMessages: Message[];
  conversationInfoTab: 'media' | 'documents' | 'links' | 'starred';
  setConversationInfoTab: (tab: 'media' | 'documents' | 'links' | 'starred') => void;
  scrollToMessage: (messageId?: string) => void;
  panelBg: string;
  inputBg: string;
  borderColor: string;
  textColor: string;
  iconColor: string;
  isDarkMode: boolean;
  lightboxImageUrl: string | null;
  setLightboxImageUrl: (url: string | null, expiresAt?: string | null) => void;
  avatarProfileUser: User | null;
  setAvatarProfileUser: (user: User | null) => void;
  onStartDirectChat?: (targetUser: User) => void;
  onStartCallWithUser?: (targetUser: User, callType: 'audio' | 'video') => void;
}

export default function ConversationInfoSidebar({
  isConversationInfoOpen, setIsConversationInfoOpen, activeConversation, chatPartner, partnerStatus,
  openGroupSettings, handleBlockToggle: _handleBlockToggle, isBlockedLocally: _isBlockedLocally, mediaMessages, linkItems,
  conversationStarredMessages, conversationInfoTab, setConversationInfoTab, scrollToMessage,
  panelBg, inputBg, borderColor, textColor, iconColor, isDarkMode: _isDarkMode, lightboxImageUrl, setLightboxImageUrl,
  avatarProfileUser: _avatarProfileUser, setAvatarProfileUser: _setAvatarProfileUser, onStartDirectChat: _onStartDirectChat, onStartCallWithUser: _onStartCallWithUser
}: ConversationInfoSidebarProps) {
  const [viewerUser, setViewerUser] = useState<{ avatarUrl: string | null; username: string } | null>(null);
  const [isOverlay, setIsOverlay] = useState(() => window.matchMedia('(max-width: 1120px)').matches);
  const infoRef = useRef<HTMLElement>(null);
  useDialogFocus(infoRef, isConversationInfoOpen && isOverlay, () => setIsConversationInfoOpen(false));
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1120px)');
    const update = () => setIsOverlay(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const listedAttachments = mediaMessages.filter((message) => {
    const visual = message.fileType?.startsWith('image') || isVideoMessage(message);
    return conversationInfoTab === 'documents' ? !visual : visual;
  });
  const sections = { media: 'Fotoğraf ve video', documents: 'Belgeler', links: 'Bağlantılar', starred: 'Yıldızlılar' } as const;

  return (
    <>
      {isConversationInfoOpen && (
        <aside ref={infoRef} className="conversation-info-sidebar" role={isOverlay ? 'dialog' : undefined} aria-modal={isOverlay || undefined}
          tabIndex={-1} aria-label="Sohbet bilgisi" style={{ background: panelBg }}
          onKeyDown={(event) => { if (event.key === 'Escape') setIsConversationInfoOpen(false); }}>
          {/* YAN PANEL HEADER */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '15px 20px',
            borderBottom: `1px solid ${borderColor}`,
            height: '71px',
            boxSizing: 'border-box'
          }}>
            <h3 style={{ margin: 0, fontSize: '16px', color: textColor, fontWeight: 600 }}>
              {activeConversation?.isGroup ? 'Grup Bilgisi' : 'Kişi Bilgisi'}
            </h3>
            <button
              type="button"
              data-dialog-focus
              onClick={() => setIsConversationInfoOpen(false)}
              aria-label="Sohbete dön"
              style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: iconColor }}
            >
              ✖
            </button>
          </div>

          {/* KULLANICI / GRUP PROFİL ÖZET ALANI */}
          <div style={{ padding: '24px 20px', textAlign: 'center', borderBottom: `1px solid ${borderColor}` }}>
            <div
              className="avatar-circle large"
              style={{ margin: '0 auto 12px auto', width: '80px', height: '80px', fontSize: '32px', cursor: 'pointer' }}
              onClick={() => {
                const url = activeConversation?.isGroup ? activeConversation?.avatarUrl : chatPartner?.avatarUrl;
                const name = activeConversation?.isGroup ? activeConversation?.name || 'Grup' : chatPartner?.username || 'Kullanıcı';
                setViewerUser({ avatarUrl: url || null, username: name });
              }}
            >
              {activeConversation?.isGroup && activeConversation?.avatarUrl
                ? <img src={activeConversation?.avatarUrl || undefined} alt="Grup" />
                : !activeConversation?.isGroup && chatPartner?.avatarUrl
                  ? <img src={chatPartner?.avatarUrl || undefined} alt="Profil" />
                  : (activeConversation?.isGroup ? activeConversation?.name : chatPartner?.username)?.[0]?.toUpperCase()}
            </div>
            <h2 style={{ margin: '0 0 4px 0', fontSize: '18px', color: textColor }}>
              {activeConversation?.isGroup ? activeConversation?.name : chatPartner?.username}
            </h2>
            {!activeConversation?.isGroup && (
              <p style={{ margin: 0, fontSize: '12px', color: iconColor }}>{partnerStatus}</p>
            )}

            {/* GRUP AYARLARI BUTONU */}
            {activeConversation?.isGroup && (
              <button
                onClick={openGroupSettings}
                style={{
                  marginTop: '12px',
                  padding: '8px 16px',
                  background: inputBg,
                  border: `1px solid ${borderColor}`,
                  borderRadius: '20px',
                  color: textColor,
                  fontSize: '13px',
                  cursor: 'pointer',
                  fontWeight: 500
                }}
              >
                ⚙️ Grup Ayarları & Üyeler
              </button>
            )}
          </div>

          {/* TAB SEKMELERİ (Medya, Bağlantılar, Yıldızlı) */}
          <div className="conversation-info-tabs" role="group" aria-label="Paylaşılan içerik" style={{ borderBottom: `1px solid ${borderColor}`, background: inputBg }}>
            {(Object.keys(sections) as Array<keyof typeof sections>).map((tab) => (
              <button
                key={tab}
                type="button"
                aria-pressed={conversationInfoTab === tab}
                onClick={() => setConversationInfoTab(tab)}
                style={{
                  flex: 1,
                  padding: '12px 4px',
                  background: 'none',
                  border: 'none',
                  borderBottom: conversationInfoTab === tab ? '2px solid #f97316' : '2px solid transparent',
                  color: conversationInfoTab === tab ? 'var(--focus-color)' : iconColor,
                  fontSize: '12px',
                  fontWeight: conversationInfoTab === tab ? 'bold' : 'normal',
                  cursor: 'pointer'
                }}
              >
                {sections[tab]}
              </button>
            ))}
          </div>

          {/* TAB İÇERİKLERİ */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
            {/* 1. MEDYA VE DOSYALAR TABI */}
            {(conversationInfoTab === 'media' || conversationInfoTab === 'documents') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {listedAttachments.length === 0 ? (
                  <p style={{ textAlign: 'center', color: iconColor, fontSize: '14px', padding: '20px 0' }}>
                    {conversationInfoTab === 'documents' ? 'Henüz dosya paylaşılmadı.' : 'Henüz fotoğraf veya video paylaşılmadı.'}
                  </p>
                ) : (
                  listedAttachments.map((message) => (
                    <div
                      key={message.id}
                      style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px', borderRadius: '10px', background: inputBg }}
                    >
                      <button
                        type="button"
                        aria-label={message.encryptedFileMetadata ? 'Dosyanın mesajına git' : message.fileName ? `${message.fileName} dosyasını aç` : 'Medyayı aç'}
                        onClick={() => {
                          if (message.encryptedFileMetadata) { scrollToMessage(message.id); return; }
                          if (!message.fileUrl) return;
                          if (message.fileType === 'image' || message.fileType?.startsWith('image')) {
                            setLightboxImageUrl(message.fileUrl, message.expiresAt);
                          } else {
                            window.open(message.fileUrl, '_blank', 'noopener,noreferrer');
                          }
                        }}
                        style={{ position: 'relative', width: '50px', height: '50px', padding: 0, borderRadius: '8px', border: 'none', background: '#f97316', color: '#ffffff', cursor: message.fileUrl ? 'pointer' : 'default', overflow: 'hidden', flexShrink: 0 }}
                      >
                        {(message.fileType === 'image' || message.fileType?.startsWith('image')) && message.fileUrl && !message.encryptedFileMetadata
                          ? <img src={message.fileUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                          : isVideoMessage(message) && message.fileUrl && !message.encryptedFileMetadata
                            ? <>
                              <video src={message.fileUrl} muted playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                              <span aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(17,24,39,0.24)' }}>
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                              </span>
                            </>
                            : <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>}
                      </button>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ color: textColor, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {message.fileName || (message.fileType === 'image' ? 'Görsel' : isVideoMessage(message) ? 'Video' : 'Dosya')}
                        </div>
                        <button
                          type="button"
                          onClick={() => scrollToMessage(message.id)}
                          style={{ border: 'none', background: 'transparent', color: '#f97316', padding: 0, cursor: 'pointer', fontSize: '13px', marginTop: '4px' }}
                        >
                          Mesaja git
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* 2. PAYLAŞILAN BAĞLANTILAR TABI */}
            {conversationInfoTab === 'links' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {linkItems.length === 0 ? (
                  <p style={{ textAlign: 'center', color: iconColor, fontSize: '13px' }}>Henüz bağlantı paylaşılmadı.</p>
                ) : (
                  linkItems.map((item, idx) => (
                    <a key={idx} href={item.url} target="_blank" rel="noreferrer" style={{ padding: '8px 12px', background: inputBg, borderRadius: '8px', color: '#3b82f6', textDecoration: 'none', fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      🔗 {item.url}
                    </a>
                  ))
                )}
              </div>
            )}

            {/* 4. YILDIZLI MESAJLAR TABI */}
            {conversationInfoTab === 'starred' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {conversationStarredMessages.length === 0 ? (
                  <p style={{ textAlign: 'center', color: iconColor, fontSize: '13px' }}>Yıldızlı mesaj bulunmuyor.</p>
                ) : (
                  conversationStarredMessages.map((msg) => (
                    <button type="button" key={msg.id} className="conversation-starred-message" onClick={() => scrollToMessage(msg.id)}>
                      <strong>{msg.sender?.username || 'Kullanıcı'}</strong>
                      <span>{getMessagePreview(msg)}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      )}

      {lightboxImageUrl && (
        <div className="lightbox-overlay" onClick={() => setLightboxImageUrl(null)}>
          <button
            type="button"
            className="lightbox-close-btn"
            onClick={() => setLightboxImageUrl(null)}
            aria-label="Görsel önizlemeyi kapat"
          >
            ✕
          </button>
          <img
            src={lightboxImageUrl}
            alt="Görsel önizleme"
            className="lightbox-img"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}

      {/* AVATAR GÖRÜNTÜLEME MODALI */}
      {viewerUser && (
        <AvatarViewerModal
          avatarUrl={viewerUser.avatarUrl}
          username={viewerUser.username}
          onClose={() => setViewerUser(null)}
        />
      )}
    </>
  );
}
