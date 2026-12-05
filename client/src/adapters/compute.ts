// Compute router: the same analysis runs on the server or in a Web Worker on this device.
export interface AnalysisResult {
  total: number;
  counts: Record<string, number>;
  keywords: { word: string; count: number }[];
  hotspots: { lat: number; lng: number; reports: number }[];
  anomalies: number;
  computeMs: number;
  location: 'server' | 'device';
}

let worker: Worker | null = null;
let seq = 0;

export function warm() {
  if (!worker) worker = new Worker(new URL('../workers/analyze.worker.ts', import.meta.url), { type: 'module' });
}

export const isWarm = () => worker != null;

export function runLocal(reports: unknown[]): Promise<AnalysisResult> {
  warm();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.id !== id) return;
      worker!.removeEventListener('message', onMessage);
      resolve(e.data.result);
    };
    worker!.addEventListener('message', onMessage);
    worker!.addEventListener('error', reject, { once: true });
    worker!.postMessage({ id, reports });
  });
}
