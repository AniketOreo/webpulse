// Network monitor: active probes plus the browser's Network Information API.
import { elapsedOf, simFetch } from './sim';

export async function ping(): Promise<{ ok: boolean; rtt: number | null }> {
  try {
    const res = await simFetch(`/api/ping?ts=${Date.now()}`, { timeout: 2500, cache: 'no-store' });
    return { ok: true, rtt: elapsedOf(res) };
  } catch {
    return { ok: false, rtt: null };
  }
}

/** Downloads an incompressible payload and returns the measured throughput in kbps. */
export async function throughput(rttEstimate: number): Promise<number | null> {
  const kb = 24;
  try {
    const res = await simFetch(`/api/probe?kb=${kb}&ts=${Date.now()}`, { timeout: 5000, cache: 'no-store' });
    const ms = elapsedOf(res) - rttEstimate;
    return (kb * 1024 * 8) / Math.max(5, ms);
  } catch {
    return null;
  }
}

export interface NetInfo {
  effectiveType: string;
  downlink: number | null;
  rtt: number | null;
  saveData: boolean;
}

export function netInfo(): NetInfo | null {
  const c = (navigator as unknown as { connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean } }).connection;
  if (!c) return null;
  return { effectiveType: c.effectiveType ?? 'unknown', downlink: c.downlink ?? null, rtt: c.rtt ?? null, saveData: !!c.saveData };
}

export const ECT_RANK: Record<string, number> = { 'slow-2g': 0, '2g': 1, '3g': 2, '4g': 3 };

/** effectiveType for simulated conditions, so the panel reads like the real API would. */
export function simulatedEct(kbps: number, offline: boolean): string {
  if (offline) return 'offline';
  if (kbps > 7000) return '4g';
  if (kbps > 700) return '3g';
  if (kbps > 150) return '2g';
  return 'slow-2g';
}
