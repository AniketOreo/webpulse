export type Mode = 'predictive' | 'reactive';
export type NetState = 'GOOD' | 'AT_RISK' | 'DEGRADED' | 'OFFLINE';
export type Quality = 'hd' | 'md' | 'ld';
export type CacheStrategy = 'network-only' | 'network-first' | 'stale-while-revalidate' | 'cache-first' | 'cache-only';

/** Network conditions the simulator imposes, in scenario time. */
export interface Conditions {
  rtt: number; // ms
  kbps: number; // bandwidth
  loss: number; // 0..1 chance a request is dropped
  offline: boolean;
}

export interface Sample {
  t: number; // scenario seconds
  ok: boolean;
  rtt: number | null; // ms, null when the probe failed
  kbps?: number;
}

export interface Prediction {
  p: number; // probability of degradation within the horizon
  horizon: number;
  level: number;
  trend: number; // ms per second
  forecast: { h: number; rtt: number }[];
  eta: number | null; // seconds until RTT is forecast to cross the threshold
  jitter: number;
  loss: number;
  kbps: number | null;
  features: number[];
}

export interface Policy {
  prefetch: 'lazy' | 'aggressive' | 'critical' | 'none';
  api: 'direct' | 'direct-no-queue' | 'defer-background' | 'queue' | 'outbox' | 'failing';
  syncEvery: number | null;
  media: Quality;
  compress: boolean;
  trim: boolean;
  cache: CacheStrategy;
  compute: 'server' | 'server-warm' | 'local';
  deferBackground: boolean;
  outboxFallback: boolean;
}

export interface LogEntry {
  id: number;
  t: number;
  text: string;
  /** The same event in everyday words, for the Simple view. */
  plain?: string;
  kind: 'info' | 'risk' | 'act' | 'bad' | 'good' | 'user';
}

export interface ReportSummary {
  id: string;
  title: string;
  severity: 'High' | 'Medium' | 'Low';
  author: string;
  notes: string;
  imageId: number;
  createdAt: number;
  lat: number;
  lng: number;
  sensorReadings?: number;
}

export interface FeedItem {
  report: ReportSummary;
  img: { status: 'loading' | 'ok' | 'failed'; url?: string; quality?: Quality; source?: 'network' | 'cache' };
}

export interface LocalReport {
  clientId: string;
  title: string;
  severity: string;
  status: 'sending' | 'queued' | 'synced' | 'failed';
  t: number;
}

export interface RunMetrics {
  actions: number;
  actionsOk: number;
  actionsQueued: number;
  actionsFailed: number;
  waits: number[]; // scenario seconds the user waited per action
  imagesShown: number;
  imagesFailed: number;
  bytesUp: number;
  bytesDown: number;
  bytesSaved: number;
  requestsFailed: number;
  deferred: number;
  prefetched: number;
  firstWarningT: number | null;
  firstDegradedT: number | null;
  tp: number; fp: number; fn: number; tn: number;
}

export interface BenchResult {
  mode: Mode;
  scenarioId: string;
  at: number;
  metrics: RunMetrics;
}
