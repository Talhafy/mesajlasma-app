import { useRef, useState } from 'react';
import { useDialogFocus } from '../../../hooks/useDialogFocus';

import { durations } from '../../../hooks/useExpiryClock';

export function TimerIcon() {
  return <svg viewBox="0 0 32 32" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M16 3.5a12.5 12.5 0 1 1-9 21.2" />
    <path d="M4.8 21.5l-.7-1.8m-.6-3.9.2-1.8m1.3-3.8 1-1.5m2.9-2.8 1.7-.9" />
    <path d="M16 8.5V16l5 3" />
  </svg>;
}

export default function DisappearingSettings({ value, save, close }: {
  value: number | null; save: (duration: number | null) => Promise<void>; close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useDialogFocus(ref, true, close);
  const change = async (seconds: number | null) => {
    if (saving) return;
    if (seconds === value) { close(); return; }
    setSaving(true);
    try { await save(seconds); close(); }
    catch { setError('Süre kaydedilemedi. Tekrar dene.'); setSaving(false); }
  };
  return <div className="expiry-overlay" onClick={close}>
    <div className="expiry-dialog" role="dialog" aria-modal="true" aria-labelledby="expiry-title" aria-describedby="expiry-help"
      ref={ref} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
      <header><span className="expiry-emblem"><TimerIcon /></span>
        <button className="expiry-close" type="button" aria-label="Kapat" onClick={close}>×</button>
      </header>
      <h2 id="expiry-title">Süreli mesajlar</h2>
      <p id="expiry-help">Bu sohbetteki yeni mesajlar, gönderildikten sonra seçtiğin süre dolunca kaybolur.</p>
      <fieldset disabled={saving} aria-busy={saving}><legend>Mesaj süresi</legend>
        {durations.map(({ seconds, label }) => <label key={label} className={seconds === value ? 'expiry-selected' : ''}>
          <input type="radio" name="message-duration" checked={seconds === value} data-dialog-focus={seconds === value || undefined}
            onChange={() => void change(seconds)} />
          <span>{label}</span>
        </label>)}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </div>
  </div>;
}
