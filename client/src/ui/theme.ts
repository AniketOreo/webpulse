import type { LogEntry, NetState } from '../pulse/types';

export const STATE_STYLE: Record<NetState, { label: string; fg: string; bg: string; border: string }> = {
  GOOD: { label: 'GOOD', fg: '#0F766E', bg: '#ECFDF5', border: '#A7F3D0' },
  AT_RISK: { label: 'AT RISK · PREDICTED', fg: '#B45309', bg: '#FFF7ED', border: '#FED7AA' },
  DEGRADED: { label: 'DEGRADED', fg: '#B91C1C', bg: '#FEF2F2', border: '#FECACA' },
  OFFLINE: { label: 'OFFLINE', fg: '#1F2937', bg: '#E5E7EB', border: '#D1D5DB' },
};

export const LOG_COLOR: Record<LogEntry['kind'], string> = {
  info: '#64748B', risk: '#B45309', act: '#1D4ED8', bad: '#B91C1C', good: '#0F766E', user: '#7C3AED',
};

export const kb = (b: number) => (b >= 1024 * 1024 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`);

export function median(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function percentile(xs: number[], p: number) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}
