import { useEffect, useReducer } from 'react';

export const durations = [
  { seconds: null, label: 'Kapalı' }, { seconds: 3600, label: '1 saat' },
  { seconds: 86400, label: '24 saat' }, { seconds: 604800, label: '7 gün' },
  { seconds: 7776000, label: '90 gün' }
];

export const durationLabel = (seconds?: number | null) => durations.find((item) => item.seconds === seconds)?.label ?? 'Kapalı';

export type MessageLifetime = { expiresAt?: string | null };
export const stillVisible = (item: MessageLifetime, now = Date.now()) =>
  item.expiresAt == null || Date.parse(item.expiresAt) > now;

export function useExpiryClock(items: readonly (MessageLifetime | null | undefined)[]) {
  const [tick, refresh] = useReducer((value: number) => value + 1, 0);
  const now = Date.now();
  let next = Infinity;
  for (const item of items) {
    const end = item?.expiresAt ? Date.parse(item.expiresAt) : 0;
    if (end > now && end < next) next = end;
  }
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(refresh, Math.min(2_147_000_000, Math.max(0, next - Date.now())));
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [next, tick]);
  return now;
}
