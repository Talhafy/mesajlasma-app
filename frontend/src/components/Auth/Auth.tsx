/**
 * ============================================================================
 * KULLANICI GİRİŞ VE KAYIT BİLEŞENİ (Auth Component)
 * ============================================================================
 * 
 * Bu bileşen, kullanıcıların sisteme giriş yapmasını (Login) veya yeni hesap
 * oluşturmasını (Register) sağlayan ana arayüz ekranıdır.
 * 
 * ÖZELLİKLER:
 * 1. Giriş ve Kayıt Formları Arasında Akıcı Geçiş (State-based View Switching)
 * 2. Şifre Göster/Gizle Parola Butonu (Password Visibility Toggle)
 * 3. Hata Mesajı ve Zod Doğrulama Uyarısı Gösterimi (Error Alerts)
 * 4. SSO (Google / Apple) Demo Giriş Butonları
 */

import React, { useState } from 'react';
import { api } from '../../api/httpClient';
import './Auth.css';
import type { User } from '../../types/chat';

interface AuthProps {
  /** Giriş başarılı olduğunda token ve kullanıcı nesnesiyle çağrılan geribildirim fonksiyonu */
  onLoginSuccess: (token: string, user: User, password: string) => Promise<void>;
  notice?: string;
}

export default function Auth({ onLoginSuccess, notice }: AuthProps) {
  // Görünüm Durumu: 'login' (Giriş) veya 'register' (Kayıt)
  const [currentView, setCurrentView] = useState<'login' | 'register'>('login');

  // Form Alanı Durumları
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  
  // Arayüz Durumları
  const [hataMesaji, setHataMesaji] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  /**
   * KAYIT İŞLEMİ HANDLER (Register Form Submission)
   */
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setHataMesaji('');

    // Ön Yüz Şifre Eşleşme Kontrolü
    if (password !== confirmPassword) {
      return setHataMesaji('Şifreler birbiriyle eşleşmiyor!');
    }
    
    setIsLoading(true);
    try {
      await api.post('/register', { username, email, password });
      alert('Kayıt başarılı! Lütfen giriş yapın.');
      setCurrentView('login');
      setPassword('');
      setConfirmPassword('');
    } catch (error: unknown) {
      const err = error as { response?: { data?: { error?: string; details?: Array<{ message: string }> } } };
      const serverError = err.response?.data;
      if (serverError?.details && Array.isArray(serverError.details)) {
        const detailMsg = serverError.details.map((d: { message: string }) => d.message).join(' ');
        setHataMesaji(detailMsg);
      } else {
        setHataMesaji(serverError?.error || 'Kayıt başarısız.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * GİRİŞ İŞLEMİ HANDLER (Login Form Submission)
   */
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setHataMesaji('');
    setIsLoading(true);
    try {
      const response = await api.post('/login', { identifier, password });
      const { accessToken, user } = response.data;
      await onLoginSuccess(accessToken, user, password);
      setPassword('');
    } catch (error: unknown) {
      const err = error as { response?: { data?: { error?: string; details?: Array<{ message: string }> } } };
      const serverError = err.response?.data;
      if (serverError?.details && Array.isArray(serverError.details)) {
        const detailMsg = serverError.details.map((d: { message: string }) => d.message).join(' ');
        setHataMesaji(detailMsg);
      } else {
        setHataMesaji(serverError?.error || 'Giriş başarısız. Bilgilerinizi kontrol edin.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const isLogin = currentView === 'login';

  return (
    <div className="auth-page">
      {/* SOL PANEL (TANITIM VE LOGO ALANI) */}
      <div className="auth-left-panel">
        <div className="brand-header">
          <div className="brand-logo-container">
            <svg className="brand-logo-svg" viewBox="0 0 100 100" width="56" height="56">
              <defs>
                <filter id="lightning-fractal" x="-30%" y="-30%" width="160%" height="160%">
                  <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="4" result="noise" />
                  <feDisplacementMap in="SourceGraphic" in2="noise" scale="8" xChannelSelector="R" yChannelSelector="G" />
                </filter>
              </defs>

              <g filter="url(#lightning-fractal)" strokeLinecap="round" strokeLinejoin="round">
                <path className="old-lightning-hair" d="M26 35 L18 52 L28 68 L16 88" fill="none" strokeWidth="2.2" />
                <path className="old-lightning-hair" d="M42 35 L38 52 L48 68 L36 88" fill="none" strokeWidth="2.2" />
                <path className="old-lightning-hair" d="M58 35 L62 52 L54 68 L64 88" fill="none" strokeWidth="2.2" />
                <path className="old-lightning-hair" d="M74 35 L82 52 L72 68 L80 88" fill="none" strokeWidth="2.2" />
              </g>

              <path className="brand-cloud" d="M20 32 C 20 20, 35 15, 50 20 C 65 15, 80 20, 80 32 C 92 32, 95 42, 85 49 C 75 53, 35 53, 28 52 L 12 65 C 12 65, 18 57, 18 49 C 5 42, 8 32, 20 32 Z" />

              <circle className="discord-face-element" cx="38" cy="30" r="3" fill="#ffffff" />
              <circle className="discord-face-element" cx="62" cy="30" r="3" fill="#ffffff" />
              <path className="discord-face-element" d="M42 37 Q50 43 58 37" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>
          <span>Thunder</span>
        </div>

        <div className="brand-body">
          <h1>Güvenli İletişimin <span>En Hızlı</span> Hali</h1>
          <p>Arkadaşlarınızla, iş ortaklarınızla veya sevdiklerinizle güvenli bağlantı, özel dosya depolama ve güçlü iletişim araçları sunan Thunder dünyasında buluşun.</p>
        </div>

        <div className="brand-footer">
          &copy; {new Date().getFullYear()} Thunder.app. Tüm hakları saklıdır.
        </div>
        
        <div className="brand-graphics">
          <div className="circle-shape-1" />
          <div className="circle-shape-2" />
          <div className="geometric-grid" />
        </div>
      </div>

      {/* SAĞ PANEL (GİRİŞ VE KAYIT FORMLARI ALANI) */}
      <div className="auth-right-panel">
        <div className="auth-card">
          <div className="auth-header">
            <h2>{isLogin ? 'Tekrar Hoş Geldiniz' : 'Hesap Oluşturun'}</h2>
            <p>{isLogin ? 'E-posta adresiniz veya kullanıcı adınızla giriş yapın.' : 'Aramıza katılmak için formu doldurun.'}</p>
          </div>

          {/* HATA BİLDİRİM UYARISI */}
          {notice && !hataMesaji && <p className="auth-session-notice" role="status">{notice}</p>}
          {hataMesaji && (
            <div className="error-alert">
              <svg className="error-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
              </svg>
              <span>{hataMesaji}</span>
            </div>
          )}

          <form onSubmit={isLogin ? handleLogin : handleRegister} className="auth-form-new">
            {!isLogin ? (
              <>
                {/* KAYIT OL INPUT ALANLARI */}
                <div className="input-group">
                  <label htmlFor="reg-username">Kullanıcı Adı</label>
                  <div className="input-wrapper">
                    <svg className="input-icon-left" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                      <circle cx="12" cy="7" r="4"></circle>
                    </svg>
                    <input
                      id="reg-username"
                      type="text"
                      className="auth-input-new"
                      placeholder="Kullanıcı adınızı seçin"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                      disabled={isLoading}
                    />
                  </div>
                </div>

                <div className="input-group">
                  <label htmlFor="reg-email">E-posta</label>
                  <div className="input-wrapper">
                    <svg className="input-icon-left" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                      <polyline points="22,6 12,13 2,6"></polyline>
                    </svg>
                    <input
                      id="reg-email"
                      type="email"
                      className="auth-input-new"
                      placeholder="E-posta adresinizi girin"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      disabled={isLoading}
                    />
                  </div>
                </div>

                <div className="input-group">
                  <label htmlFor="reg-password">Şifre</label>
                  <div className="input-wrapper">
                    <svg className="input-icon-left" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                      <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                    </svg>
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      className="auth-input-new"
                      placeholder="Güçlü bir şifre belirleyin"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowPassword(!showPassword)}
                      tabIndex={-1}
                    >
                      {showPassword ? (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                          <line x1="1" y1="1" x2="23" y2="23"></line>
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                          <circle cx="12" cy="12" r="3"></circle>
                        </svg>
                      )}
                    </button>
                  </div>
                </div>

                <div className="input-group">
                  <label htmlFor="reg-confirm-password">Şifre Tekrar</label>
                  <div className="input-wrapper">
                    <svg className="input-icon-left" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                      <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                    </svg>
                    <input
                      id="reg-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      className="auth-input-new"
                      placeholder="Şifrenizi tekrar yazın"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      tabIndex={-1}
                    >
                      {showConfirmPassword ? (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                          <line x1="1" y1="1" x2="23" y2="23"></line>
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                          <circle cx="12" cy="12" r="3"></circle>
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* GİRİŞ YAP INPUT ALANLARI */}
                <div className="input-group">
                  <label htmlFor="login-id">E-posta veya Kullanıcı Adı</label>
                  <div className="input-wrapper">
                    <svg className="input-icon-left" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                      <circle cx="12" cy="7" r="4"></circle>
                    </svg>
                    <input
                      id="login-id"
                      type="text"
                      className="auth-input-new"
                      placeholder="E-posta veya kullanıcı adı girin"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      required
                      disabled={isLoading}
                    />
                  </div>
                </div>

                <div className="input-group">
                  <label htmlFor="login-password">Şifre</label>
                  <div className="input-wrapper">
                    <svg className="input-icon-left" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                      <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                    </svg>
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      className="auth-input-new"
                      placeholder="Şifrenizi girin"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowPassword(!showPassword)}
                      tabIndex={-1}
                    >
                      {showPassword ? (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                          <line x1="1" y1="1" x2="23" y2="23"></line>
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                          <circle cx="12" cy="12" r="3"></circle>
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              </>
            )}

            <button type="submit" className="submit-btn-new" disabled={isLoading}>
              {isLoading && <span className="spinner-new" />}
              <span>{isLogin ? 'Giriş Yap' : 'Kayıt Ol'}</span>
            </button>

            {/* FORM GÖRÜNÜM DEĞİŞTİRME LİNKİ */}
            <div className="auth-switch-text">
              {isLogin ? 'Hesabınız yok mu?' : 'Zaten üye misiniz?'}
              <button
                type="button"
                className="auth-switch-link"
                disabled={isLoading}
                onClick={() => {
                  setCurrentView(isLogin ? 'register' : 'login');
                  setHataMesaji('');
                  setPassword('');
                  setConfirmPassword('');
                }}
              >
                {isLogin ? 'Kayıt Olun' : 'Giriş Yapın'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
