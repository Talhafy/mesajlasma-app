import { useId, useRef, useState, type FormEvent } from 'react';
import './Modals.css';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import type { User } from '../../types/chat';
import Button from '../UI/Button';

/**
 * CreateGroupModal bileşenine iletilen prop'ların tip tanımlamaları.
 * Modal kendi durumunu (state) tutmaz; ana uygulama (App.tsx) seviyesindeki state ve handler'ları alarak çalışır.
 * Bu sayede grup kurulduktan sonra sohbet ve grup listeleri tek bir merkezden güncellenebilir.
 */
interface CreateGroupModalProps {
  /** Grup oluşturma modalının görünürlüğünü kontrol eden tetikleyici fonksiyon */
  setIsGroupModalOpen: (isOpen: boolean) => void;
  /** Giriş yapılan mevcut yeni grup adı metni */
  newGroupName: string;
  /** Grup adını güncellemek için kullanılan setter fonksiyonu */
  setNewGroupName: (name: string) => void;
  /** Gruba eklenebilecek mevcut sistem kullanıcılarının listesi */
  usersList: User[];
  /** Gruba dahil edilmek üzere seçilmiş kullanıcıların ID dizisi */
  selectedMembers: string[];
  /** Bir kullanıcının gruba eklenme / çıkarılma seçimini tersine çeviren fonksiyon */
  toggleMemberSelection: (userId: string) => void;
  /** Grup oluşturma işlemini API tarafında başlatacak fonksiyon */
  handleCreateGroup: () => Promise<void>;
}

/**
 * Kullanıcının yeni bir grup sohbeti oluşturmasına olanak tanıyan modal bileşeni.
 * Grup adı girdisini doğrular ve listeden üye seçilmesini sağlar.
 */
export default function CreateGroupModal({
  setIsGroupModalOpen, newGroupName, setNewGroupName, usersList,
  selectedMembers, toggleMemberSelection, handleCreateGroup
}: CreateGroupModalProps) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const submitting = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = () => { if (!submitting.current) setIsGroupModalOpen(false); };
  useDialogFocus(dialog, true, close);

  /**
   * Form gönderilmek istendiğinde çalışan doğrulama fonksiyonu.
   * Grup adının boş olup olmadığını kontrol eder, geçerliyse üst bileşendeki `handleCreateGroup` fonksiyonunu çağırır.
   */
  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current || selectedMembers.length === 0) return;
    if (!newGroupName.trim()) {
      setErrorMessage('Grup adı boş bırakılamaz. Lütfen bir grup adı girin.');
      return;
    }
    submitting.current = true;
    setIsCreating(true);
    setErrorMessage(null);
    try {
      await handleCreateGroup();
    } catch {
      setErrorMessage('Grup oluşturulamadı. Tekrar deneyin.');
    } finally {
      submitting.current = false;
      setIsCreating(false);
    }
  };

  return (
    // Modal karartılmış arka plan overlay alanı
    <div className="settings-overlay">
      {/* Modal pencere kapsayıcısı */}
      <div ref={dialog} className="settings-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={{width: '350px'}}>
        {/* Modal Başlık ve Kapat Butonu */}
        <div className="settings-header">
          <h2 id={titleId}>👥 Yeni Grup Oluştur</h2>
          <Button text="✕" onClick={close} variant="ghost" aria-label="Grup oluşturmayı kapat" disabled={isCreating} />
        </div>

        {/* Modal Gövde İçeriği */}
        <form className="settings-body" onSubmit={(event) => void handleSubmit(event)}>
          {/* Hata Mesajı Alanı (Varsa gösterilir) */}
          {errorMessage && (
            <div className="settings-msg error" role="alert" style={{ marginBottom: '15px' }}>
              ⚠️ {errorMessage}
            </div>
          )}

          {/* Grup Adı Giriş Kutusu (Input) */}
          <input 
            type="text" 
            data-dialog-focus
            aria-label="Grup adı"
            placeholder="Grup Adı (Örn: Proje Ekibi)" 
            value={newGroupName} 
            disabled={isCreating}
            onChange={(e) => {
              setNewGroupName(e.target.value);
              // Kullanıcı yazı yazmaya başladığında hata mesajını temizle
              if (errorMessage) setErrorMessage(null);
            }} 
            style={{
              width: '100%', 
              padding: '10px 12px', 
              boxSizing: 'border-box', 
              marginBottom: '15px', 
              border: '1px solid var(--border-color, #ddd)', 
              borderRadius: '8px', 
              background: 'transparent',
              color: 'inherit',
              fontSize: '14px'
            }} 
          />

          {/* Üye Seçim Başlığı */}
          <h4 style={{fontSize: '14px', color: 'var(--text-color, #555)', margin: '0 0 10px 0', fontWeight: 600}}>
            Kişileri Seçin
          </h4>

          {/* Kullanıcı Listesi Kaydırılabilir Alanı */}
          <div style={{
            maxHeight: '220px', 
            overflowY: 'auto', 
            marginBottom: '20px', 
            border: '1px solid var(--border-color, #eee)', 
            borderRadius: '8px', 
            padding: '4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            boxSizing: 'border-box'
          }}>
            {usersList.length === 0 ? (
              <p style={{fontSize: '13px', color: '#888', padding: '15px', textAlign: 'center'}}>
                Sisteme kayıtlı başka kullanıcı yok.
              </p>
            ) : (
              usersList.map(user => {
                const isSelected = selectedMembers.includes(user.id);
                return (
                  <button
                    type="button"
                    key={user.id} 
                    aria-pressed={isSelected}
                    disabled={isCreating}
                    onClick={() => toggleMemberSelection(user.id)}
                    style={{
                      display: 'flex', 
                      alignItems: 'center', 
                      padding: '8px 10px', 
                      borderRadius: '6px',
                      cursor: 'pointer',
                      background: isSelected ? 'rgba(249, 115, 22, 0.08)' : 'transparent',
                      transition: 'background 0.2s',
                    }}
                    className="group-member-select-item"
                  >
                    {/* Özel Dairesel Seçim İkonu (Checkbox) */}
                    <span aria-hidden="true" style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      border: `2px solid ${isSelected ? '#f97316' : '#b0b0b0'}`,
                      background: isSelected ? '#f97316' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.2s',
                      marginRight: '12px',
                      flexShrink: 0
                    }}>
                      {isSelected && <span style={{ color: 'white', fontSize: '11px', fontWeight: 'bold' }}>✓</span>}
                    </span>

                    {/* Kullanıcı Profil Resmi veya Baş Harf Avatarı */}
                    <span aria-hidden="true" style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      background: '#f97316',
                      color: 'white',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '15px',
                      fontWeight: 'bold',
                      overflow: 'hidden',
                      marginRight: '12px',
                      flexShrink: 0
                    }}>
                      {user.avatarUrl ? (
                        <img src={user.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        user.username?.[0]?.toUpperCase()
                      )}
                    </span>

                    {/* Kullanıcı Adı */}
                    <span style={{ fontSize: '14px', fontWeight: 500 }}>{user.username}</span>
                  </button>
                );
              })
            )}
          </div>

          {/* Grubu Oluşturma Butonu */}
          <div aria-live="polite">
            <Button
              type="submit"
              text={isCreating ? 'Grup oluşturuluyor…' : 'Grubu Kur'}
              fullWidth={true}
              disabled={isCreating || selectedMembers.length === 0}
            />
          </div>
        </form>
      </div>
    </div>
  );
}

