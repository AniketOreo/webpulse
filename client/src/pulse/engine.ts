// WebPulse engine: runs the monitor every second, feeds the predictor, lets the policy engine
// pick a network state, and drives every adapter from that state. All UI state lives in `store`.
import { createStore } from './store';
import { sim, simFetch, traffic, resetTraffic } from './sim';
import { ping, throughput, netInfo, simulatedEct, ECT_RANK, type NetInfo } from './monitor';
import { Predictor } from './predictor';
import { PolicyEngine, policyFor, RANK } from './policy';
import { scenarioById } from './scenarios';
import * as cache from '../adapters/cache';
import * as media from '../adapters/media';
import { outbox, type OutboxItem } from '../adapters/outbox';
import { gzip } from '../adapters/compress';
import * as compute from '../adapters/compute';
import type { AnalysisResult } from '../adapters/compute';
import type {
  BenchResult, Conditions, FeedItem, LocalReport, LogEntry, Mode, NetState, Policy, Prediction, ReportSummary, RunMetrics, Sample,
} from './types';

type Outcome = 'ok' | 'cached' | 'queued' | 'failed';

export const emptyMetrics = (): RunMetrics => ({
  actions: 0, actionsOk: 0, actionsQueued: 0, actionsFailed: 0, waits: [], imagesShown: 0, imagesFailed: 0,
  bytesUp: 0, bytesDown: 0, bytesSaved: 0, requestsFailed: 0, deferred: 0, prefetched: 0,
  firstWarningT: null, firstDegradedT: null, tp: 0, fp: 0, fn: 0, tn: 0,
});

export interface Detail {
  status: 'loading' | 'ok' | 'failed';
  id: string;
  report?: ReportSummary & { sensorLog?: number[] };
  source?: 'network' | 'cache';
}

export type View = 'simple' | 'technical';

export interface AppState {
  view: View;
  mode: Mode;
  scenarioId: string;
  speed: number;
  autoActions: boolean;
  running: boolean;
  t: number;
  conditions: Conditions | null;
  samples: Sample[];
  kbps: number | null;
  prediction: Prediction | null;
  netState: NetState;
  policy: Policy;
  log: LogEntry[];
  metrics: RunMetrics;
  feed: FeedItem[];
  page: number;
  hasMore: boolean;
  feedError: string;
  localReports: LocalReport[];
  outboxCount: number;
  detail: Detail | null;
  analysis: AnalysisResult | null;
  analysisStatus: 'idle' | 'running' | 'done' | 'failed';
  syncVersion: number;
  syncCount: number;
  lastSyncT: number | null;
  netInfo: NetInfo | null;
  online: boolean;
  modelUpdates: number;
  results: BenchResult[];
  bench: { running: boolean; step: string };
}

const RESULTS_KEY = 'webpulse-results-v1';
const loadResults = (): BenchResult[] => {
  try {
    return JSON.parse(localStorage.getItem(RESULTS_KEY) || '[]');
  } catch {
    return [];
  }
};

export const store = createStore<AppState>({
  view: (typeof localStorage !== 'undefined' && localStorage.getItem('webpulse-view') === 'technical') ? 'technical' : 'simple',
  mode: 'predictive',
  scenarioId: 'tunnel',
  speed: 1,
  autoActions: false,
  running: false,
  t: 0,
  conditions: null,
  samples: [],
  kbps: null,
  prediction: null,
  netState: 'GOOD',
  policy: policyFor('GOOD', 'predictive'),
  log: [],
  metrics: emptyMetrics(),
  feed: [],
  page: 1,
  hasMore: true,
  feedError: '',
  localReports: [],
  outboxCount: 0,
  detail: null,
  analysis: null,
  analysisStatus: 'idle',
  syncVersion: 0,
  syncCount: 0,
  lastSyncT: null,
  netInfo: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  modelUpdates: 0,
  results: loadResults(),
  bench: { running: false, step: '' },
});

const S = () => store.get();
export const predictor = new Predictor();
const policyEngine = new PolicyEngine();

let started = false;
let engineT = 0;
let lastTick = 0;
let lastSec = -1;
let runId = 0;
let M = emptyMetrics();
let prefetchedEpisode = false;
let flushing = false;
let lastSyncSec = 0;
let benchCancelled = false;
let runDone: (() => void) | null = null;
const deferred = new Map<string, () => Promise<void>>();
const scriptDone = new Set<number>();
let scriptCount = 0;
let logId = 0;

function log(text: string, kind: LogEntry['kind'] = 'info', plain?: string) {
  const entry: LogEntry = { id: ++logId, t: Math.floor(engineT), text, kind, plain };
  store.set((s) => ({ log: [entry, ...s.log].slice(0, 120) }));
}

function bump() {
  M.bytesUp = traffic.up;
  M.bytesDown = traffic.down;
  M.requestsFailed = traffic.failed;
  store.set({ metrics: { ...M, waits: [...M.waits] } });
}

const short = (s: string) => (s.length > 28 ? `${s.slice(0, 26)}…` : s);
const kb = (b: number) => `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

// ---------------------------------------------------------------- clock

export function init() {
  if (started) return;
  started = true;
  lastTick = performance.now();
  setInterval(tick, 100);

  window.addEventListener('online', () => {
    store.set({ online: true });
    log('Browser event: back online', 'good');
    void probe();
  });
  window.addEventListener('offline', () => {
    store.set({ online: false });
    log('Browser event: offline', 'bad');
    void probe();
  });
  const conn = (navigator as unknown as { connection?: EventTarget }).connection;
  let lastEct = netInfo()?.effectiveType;
  conn?.addEventListener?.('change', () => {
    const info = netInfo();
    store.set({ netInfo: info });
    if (info && lastEct && (ECT_RANK[info.effectiveType] ?? 3) < (ECT_RANK[lastEct] ?? 3)) predictor.noteEctDrop(engineT);
    if (info) log(`Network Information API: effectiveType ${lastEct} → ${info.effectiveType}`, 'info');
    lastEct = info?.effectiveType;
  });

  predictor.onLabel = (predicted, actual) => {
    if (!S().running || S().mode !== 'predictive') return;
    if (predicted && actual) M.tp++;
    else if (predicted) M.fp++;
    else if (actual) M.fn++;
    else M.tn++;
  };

  store.set({ netInfo: netInfo(), modelUpdates: predictor.updates });
  log('Monitor started: probing /api/ping every second', 'info');
  void refreshOutboxCount();
  void loadFeed();
}

function tick() {
  const now = performance.now();
  const dt = Math.min(1, (now - lastTick) / 1000);
  lastTick = now;
  engineT += dt * (sim.running ? sim.speed : 1);
  sim.t = engineT;
  const sec = Math.floor(engineT);
  if (sec !== lastSec) {
    lastSec = sec;
    onSecond(sec);
  }
  store.set({ t: engineT, conditions: sim.conditions() });
}

function onSecond(sec: number) {
  void probe(sec);
  if (sec % 5 === 0) void probeThroughput();
  const s = S();
  if (s.policy.syncEvery && sec - lastSyncSec >= s.policy.syncEvery) {
    lastSyncSec = sec;
    void doSync();
  }
  if (sec % 5 === 2) background('telemetry', sendTelemetry);
  if (s.mode === 'predictive' && s.outboxCount > 0 && RANK[s.netState] <= RANK.AT_RISK && sec % 2 === 0) void flushOutbox();
  if (s.running && s.autoActions) runScript(sec);
  if (s.running && sim.scenario && engineT >= sim.scenario.duration) finishRun();
}

// ---------------------------------------------------------------- monitor → predictor → policy

async function probe(sec = Math.floor(engineT)) {
  const id = runId;
  const r = await ping();
  if (id !== runId) return;
  const sample: Sample = { t: sec, ok: r.ok, rtt: r.rtt };
  const samples = [...S().samples, sample].sort((a, b) => a.t - b.t).slice(-90);
  const prediction = predictor.update(sample);
  const { state, prev, changed } = policyEngine.evaluate(samples, prediction, S().mode, navigator.onLine);
  store.set({ samples, prediction, modelUpdates: predictor.updates });
  if (changed) onStateChange(prev, state, prediction);
}

async function probeThroughput() {
  const id = runId;
  const last = S().samples.at(-1);
  const k = await throughput(last?.ok && last.rtt ? last.rtt : 50);
  if (id !== runId || k == null) return;
  predictor.noteThroughput(k);
  store.set({ kbps: k });
}

function onStateChange(prev: NetState, next: NetState, pred: Prediction) {
  const { mode, running } = S();
  store.set({ netState: next, policy: policyFor(next, mode) });
  if (running) {
    if (next === 'AT_RISK' && M.firstWarningT == null) M.firstWarningT = engineT;
    if ((next === 'DEGRADED' || next === 'OFFLINE') && M.firstDegradedT == null) M.firstDegradedT = engineT;
    bump();
  }
  const improved = RANK[next] < RANK[prev];

  if (mode === 'predictive') {
    if (next === 'AT_RISK' && prev === 'GOOD') {
      const eta = pred.eta != null && pred.eta > 0 ? `in ~${Math.max(1, Math.round(pred.eta))}s` : `within ${pred.horizon}s`;
      log(`Predictor: degradation likely ${eta} (p = ${pred.p.toFixed(2)}) → AT_RISK`, 'risk', `Signal is getting worse. Trouble expected ${eta}.`);
      log('Cache strategy → stale-while-revalidate', 'act', 'Showing saved copies first, refreshing them quietly.');
      log('Background requests deferred · sync every 8s, deltas only', 'act', 'Holding back unimportant traffic and checking for updates less often.');
      log('Compression on: gzip for payloads > 1 KB', 'act', 'Shrinking uploads so they need less signal.');
      log('Media quality → 480p for new images', 'act', 'Loading lighter photos from now on.');
      compute.warm();
      log('Web Worker warmed up for on-device compute', 'act', 'Getting ready to do the number-crunching on this device.');
      if (!prefetchedEpisode) {
        prefetchedEpisode = true;
        void prefetch();
      }
    } else if (next === 'AT_RISK') {
      log('Recovering: staying cautious until the forecast clears', 'risk', 'Signal is improving. Staying careful a little longer.');
    } else if (next === 'DEGRADED') {
      log(`${prev} → DEGRADED: media 240p · cache-first · writes via outbox`, 'bad', 'Signal is weak. Using small photos and saving your changes on the device first.');
      compute.warm();
    } else if (next === 'OFFLINE') {
      log('OFFLINE: serving from cache, writes go to the outbox', 'bad', 'No signal. Working from saved copies; your changes wait safely.');
    } else if (next === 'GOOD') {
      log(`${prev} → GOOD: network-first, HD media, sync every 3s`, 'good', 'Signal is good again. Back to full quality.');
      prefetchedEpisode = false;
      void upgradeImages();
    }
    if (improved) {
      flushDeferred();
      void flushOutbox();
    }
  } else {
    if (next === 'DEGRADED') log('Slow responses detected: reacting now (media → 240p)', 'bad', 'The app only now notices things are slow.');
    else if (next === 'OFFLINE') log('Requests failing: network lost', 'bad', 'No signal, and nothing was prepared. Actions start failing.');
    else if (next === 'GOOD') {
      log('Connection restored: reloading data', 'good', 'Signal is back. Reloading what failed.');
      void upgradeImages();
    }
  }
}

// ---------------------------------------------------------------- proactive resource management

async function prefetch() {
  const id = runId;
  const s = S();
  let n = 0;
  const imageIds = new Set<number>();
  const next = s.page + 1;
  try {
    const { data } = await cache.fetchJson<{ items: ReportSummary[] }>(`/api/reports?page=${next}&size=6`, 'network-first', 6000);
    n++;
    data.items.forEach((r) => imageIds.add(r.imageId));
  } catch {
    /* best effort */
  }
  s.feed.forEach((f) => imageIds.add(f.report.imageId));
  const details = s.feed.slice(0, 8).map((f) =>
    cache.fetchJson(`/api/reports/${f.report.id}`, 'network-first', 6000).then(() => n++).catch(() => undefined));
  const images = [...imageIds].map((img) => media.prefetchImage(img, 'md').then((ok) => { if (ok) n++; }));
  await Promise.all([...details, ...images]);
  if (id !== runId) return;
  M.prefetched += n;
  bump();
  log(`Prefetched ${n} assets: next feed page, report details, images`, 'act', `Saved ${n} things you are likely to open next, while there is still signal.`);
}

function background(key: string, fn: () => Promise<void>) {
  if (S().policy.deferBackground) {
    deferred.set(key, fn); // a newer request replaces an older one with the same key
    M.deferred++;
    bump();
    return;
  }
  void fn();
}

function flushDeferred() {
  if (!deferred.size) return;
  const fns = [...deferred.values()];
  deferred.clear();
  fns.forEach((f) => void f());
  log(`Sent ${fns.length} batched background request(s); ${M.deferred} were deferred`, 'act');
}

async function sendTelemetry() {
  const s = S();
  await simFetch('/api/telemetry', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ state: s.netState, samples: s.samples.slice(-30) }),
    timeout: 5000,
  }).catch(() => undefined);
  bump();
}

async function doSync() {
  const id = runId;
  try {
    const res = await simFetch(`/api/sync?since=${S().syncVersion}`, { timeout: 6000 });
    const data = (await res.json()) as { version: number; changed: ReportSummary[] };
    if (id !== runId) return;
    const known = new Set(S().feed.map((f) => f.report.id));
    const fresh = data.changed.filter((r) => !known.has(r.id) && r.author !== 'You').slice(-3);
    store.set((s) => ({
      syncVersion: data.version,
      syncCount: s.syncCount + 1,
      lastSyncT: engineT,
      feed: [...fresh.map((r) => ({ report: r, img: { status: 'loading' as const } })), ...s.feed].slice(0, 30),
    }));
    if (fresh.length) {
      log(`Sync: ${fresh.length} new report(s) from other field agents`, 'info');
      void loadImages(fresh);
    }
  } catch {
    /* counted by the simulator */
  }
  bump();
}

// ---------------------------------------------------------------- feed and media

async function loadFeed() {
  const id = runId;
  const s = S();
  try {
    const strategy = s.policy.cache === 'network-only' ? 'network-only' : 'network-first';
    const { data } = await cache.fetchJson<{ items: ReportSummary[]; hasMore: boolean; version: number }>('/api/reports?page=1&size=6', strategy, 10000);
    if (id !== runId) return;
    store.set({ feed: data.items.map((r) => ({ report: r, img: { status: 'loading' } })), page: 1, hasMore: data.hasMore, syncVersion: data.version, feedError: '' });
    await loadImages(data.items);
  } catch {
    store.set({ feedError: 'Could not load the feed. It will load once the connection is back.' });
  }
}

function setImg(reportId: string, img: FeedItem['img']) {
  store.set((s) => ({
    feed: s.feed.map((f) => {
      if (f.report.id !== reportId) return f;
      if (f.img.url && f.img.url !== img.url) URL.revokeObjectURL(f.img.url);
      return { ...f, img };
    }),
  }));
}

async function loadImages(items: ReportSummary[]) {
  const id = runId;
  await Promise.all(items.map(async (r) => {
    const { policy } = S();
    try {
      const img = await media.loadImage(r.imageId, policy.media, policy.cache, 12000);
      if (id !== runId) return URL.revokeObjectURL(img.url);
      setImg(r.id, { status: 'ok', ...img });
      M.imagesShown++;
    } catch {
      if (id !== runId) return;
      setImg(r.id, { status: 'failed' });
      M.imagesFailed++;
    }
    bump();
  }));
}

async function upgradeImages() {
  const id = runId;
  const targets = S().feed.filter((f) => f.img.status === 'failed' || (f.img.status === 'ok' && f.img.quality !== 'hd'));
  if (!targets.length) return;
  const strategy = S().mode === 'predictive' ? 'network-first' : 'network-only';
  let n = 0;
  await Promise.all(targets.map(async (f) => {
    try {
      const img = await media.loadImage(f.report.imageId, 'hd', strategy, 12000);
      if (id !== runId) return URL.revokeObjectURL(img.url);
      setImg(f.report.id, { status: 'ok', ...img });
      n++;
    } catch {
      /* keep what we have */
    }
  }));
  if (n && id === runId) log(`Reloaded ${n} image(s) in HD`, 'good');
}

// ---------------------------------------------------------------- user actions

async function userAction(label: string, fn: () => Promise<Outcome>): Promise<Outcome> {
  const id = runId;
  const t0 = performance.now();
  let outcome: Outcome;
  try {
    outcome = await fn();
  } catch {
    outcome = 'failed';
  }
  const wait = ((performance.now() - t0) * sim.speed) / 1000;
  if (id === runId) {
    M.actions++;
    if (outcome === 'failed') M.actionsFailed++;
    else if (outcome === 'queued') M.actionsQueued++;
    else M.actionsOk++;
    M.waits.push(wait);
    bump();
  }
  const verb = { ok: 'done', cached: 'served from cache', queued: 'saved to outbox', failed: 'FAILED' }[outcome];
  const plainVerb = { ok: 'worked', cached: 'worked, using a saved copy', queued: 'kept safe on this device, sent later', failed: 'failed' }[outcome];
  log(`You: ${label} → ${verb} (${wait.toFixed(1)}s)`, outcome === 'failed' ? 'bad' : 'user', `You tried to ${label}: ${plainVerb} (${wait.toFixed(1)}s).`);
  return outcome;
}

export async function openReport(id: string) {
  const title = S().feed.find((f) => f.report.id === id)?.report.title ?? id;
  store.set({ detail: { status: 'loading', id } });
  const outcome = await userAction(`open "${short(title)}"`, async () => {
    const { data, source } = await cache.fetchJson<Detail['report']>(`/api/reports/${id}`, S().policy.cache, 10000);
    store.set({ detail: { status: 'ok', id, report: data, source } });
    return source === 'cache' ? 'cached' : 'ok';
  });
  if (outcome === 'failed') store.set({ detail: { status: 'failed', id } });
}

function makeSensorLog(n: number) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(+(50 + 8 * Math.sin(i / 40) + (Math.random() - 0.5) * 4).toFixed(2));
  return out;
}

async function postReport(body: OutboxItem, policy: Policy, timeout: number) {
  const fullJson = JSON.stringify(body);
  const fullBytes = new TextEncoder().encode(fullJson).length;
  const payload = policy.trim ? { ...body, sensorLog: body.sensorLog.filter((_, i) => i % 4 === 0) } : body;
  const json = policy.trim ? JSON.stringify(payload) : fullJson;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  let sendBody: BodyInit = json;
  let wire = new TextEncoder().encode(json).length;
  if (policy.compress && wire > 1024) {
    const gz = await gzip(json);
    if (gz) {
      sendBody = gz as unknown as BodyInit;
      wire = gz.byteLength;
      headers['content-encoding'] = 'gzip';
    }
  }
  await simFetch('/api/reports', { method: 'POST', body: sendBody, headers, timeout });
  if (wire < fullBytes) {
    M.bytesSaved += fullBytes - wire;
    log(`Upload ${policy.trim ? 'trimmed + ' : ''}compressed: ${kb(fullBytes)} → ${kb(wire)}`, 'act');
  }
  bump();
}

async function refreshOutboxCount() {
  store.set({ outboxCount: await outbox.count() });
}

function setLocalStatus(clientId: string, status: LocalReport['status']) {
  store.set((s) => ({ localReports: s.localReports.map((l) => (l.clientId === clientId ? { ...l, status } : l)) }));
}

export async function submitReport(input: { title: string; severity: string; notes: string }) {
  const body: OutboxItem = { clientId: uid(), ...input, createdAt: Date.now(), sensorLog: makeSensorLog(1800) };
  const local: LocalReport = { clientId: body.clientId, title: input.title, severity: input.severity, status: 'sending', t: engineT };
  store.set((s) => ({ localReports: [local, ...s.localReports].slice(0, 30) }));

  const enqueue = async () => {
    await outbox.add(body);
    setLocalStatus(body.clientId, 'queued');
    await refreshOutboxCount();
  };

  return userAction(`submit "${short(input.title)}"`, async () => {
    const s = S();
    if (s.mode === 'predictive') {
      if (s.policy.api === 'queue' || s.policy.api === 'outbox') {
        await enqueue();
        if (s.netState !== 'OFFLINE') void flushOutbox();
        return 'queued';
      }
      try {
        await postReport(body, s.policy, 4000);
        setLocalStatus(body.clientId, 'synced');
        return 'ok';
      } catch {
        await enqueue();
        return 'queued';
      }
    }
    try {
      await postReport(body, s.policy, 10000);
      setLocalStatus(body.clientId, 'synced');
      return 'ok';
    } catch (e) {
      setLocalStatus(body.clientId, 'failed');
      throw e;
    }
  });
}

async function flushOutbox() {
  if (flushing) return;
  flushing = true;
  const id = runId;
  let sent = 0;
  try {
    for (const item of await outbox.all()) {
      if (id !== runId) break;
      try {
        await postReport(item, { ...S().policy, compress: true }, 6000);
        await outbox.remove(item.clientId);
        setLocalStatus(item.clientId, 'synced');
        sent++;
      } catch {
        break;
      }
    }
  } finally {
    flushing = false;
    await refreshOutboxCount();
  }
  if (sent) log(`Outbox replayed: ${sent} report(s) synced, 0 lost`, 'good', `Sent ${sent} saved report(s). Nothing was lost.`);
}

export async function loadMore() {
  return userAction('load more reports', async () => {
    const s = S();
    const next = s.page + 1;
    const { data, source } = await cache.fetchJson<{ items: ReportSummary[]; hasMore: boolean }>(`/api/reports?page=${next}&size=6`, s.policy.cache, 10000);
    const known = new Set(S().feed.map((f) => f.report.id));
    const items = data.items.filter((r) => !known.has(r.id));
    store.set((st) => ({ page: next, hasMore: data.hasMore, feed: [...st.feed, ...items.map((r) => ({ report: r, img: { status: 'loading' as const } }))] }));
    void loadImages(items);
    return source === 'cache' ? 'cached' : 'ok';
  });
}

async function localDataset() {
  const { feed } = S();
  return Promise.all(feed.map(async (f) => (await cache.peekJson<ReportSummary>(`/api/reports/${f.report.id}`)) ?? f.report));
}

export async function analyze() {
  store.set({ analysisStatus: 'running' });
  const outcome = await userAction('analyze reports', async () => {
    const s = S();
    let result: AnalysisResult;
    if (s.policy.compute === 'local') {
      result = await compute.runLocal(await localDataset());
    } else {
      try {
        const res = await simFetch('/api/compute', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', timeout: s.mode === 'predictive' ? 5000 : 10000 });
        result = (await res.json()) as AnalysisResult;
      } catch (e) {
        if (s.mode !== 'predictive') throw e;
        log('Server unreachable: analysis moved to the Web Worker', 'act', 'The server cannot be reached, so this device does the analysis itself.');
        result = await compute.runLocal(await localDataset());
      }
    }
    store.set({ analysis: result, analysisStatus: 'done' });
    return 'ok';
  });
  if (outcome === 'failed') store.set({ analysisStatus: 'failed' });
}

// ---------------------------------------------------------------- scripted user and runs

const SCRIPT: [number, 'open' | 'submit' | 'more' | 'analyze'][] = [
  [6, 'open'], [12, 'open'], [18, 'open'], [20, 'submit'], [24, 'open'], [27, 'submit'], [32, 'open'],
  [34, 'submit'], [36, 'more'], [38, 'analyze'], [40, 'open'], [41, 'submit'], [50, 'open'], [52, 'submit'],
];
const AUTO_TITLES = ['Pressure drop at valve 3', 'Cable damage near mast', 'Water logging on access road', 'Pump vibration rising', 'Barrier gate jammed'];

function runScript(sec: number) {
  for (const [t, action] of SCRIPT) {
    if (t !== sec || scriptDone.has(t)) continue;
    scriptDone.add(t);
    const k = scriptCount++;
    const { feed } = S();
    if (action === 'open' && feed.length) void openReport(feed[(k * 2) % Math.min(feed.length, 6)].report.id);
    if (action === 'submit') void submitReport({ title: AUTO_TITLES[k % AUTO_TITLES.length], severity: ['High', 'Medium', 'Low'][k % 3], notes: 'Filed by the benchmark script.' });
    if (action === 'more') void loadMore();
    if (action === 'analyze') void analyze();
  }
}

export async function startRun() {
  if (S().running) stopRun();
  runId++;
  const s = S();
  const scenario = scenarioById(s.scenarioId);
  sim.running = false;
  predictor.reset();
  policyEngine.reset();
  M = emptyMetrics();
  resetTraffic();
  deferred.clear();
  prefetchedEpisode = false;
  scriptDone.clear();
  scriptCount = 0;
  s.feed.forEach((f) => f.img.url && URL.revokeObjectURL(f.img.url));
  await Promise.all([cache.clearAll(), outbox.clear()]);

  sim.scenario = scenario;
  sim.speed = s.speed;
  engineT = 0;
  sim.t = 0;
  lastSec = -1;
  lastSyncSec = 0;
  lastTick = performance.now();
  sim.running = true;
  store.set({
    running: true, t: 0, samples: [], kbps: null, prediction: null, netState: 'GOOD', policy: policyFor('GOOD', s.mode),
    log: [], metrics: emptyMetrics(), feed: [], page: 1, hasMore: true, localReports: [], outboxCount: 0, detail: null,
    analysis: null, analysisStatus: 'idle', syncCount: 0, lastSyncT: null,
  });
  log(`Scenario "${scenario.name}" started · ${s.mode === 'predictive' ? 'Predictive (WebPulse on)' : 'Reactive baseline'} · ${s.speed}x`, 'info');
  await loadFeed();
}

function finishRun() {
  const s = S();
  sim.running = false;
  bump();
  const result: BenchResult = { mode: s.mode, scenarioId: s.scenarioId, at: Date.now(), metrics: { ...M, waits: [...M.waits] } };
  const results = [...s.results, result].slice(-20);
  try {
    localStorage.setItem(RESULTS_KEY, JSON.stringify(results));
  } catch {
    /* ignore */
  }
  store.set({ running: false, results, conditions: null });
  log(`Run complete: ${M.actions} actions, ${M.actionsFailed} failed, ${M.actionsQueued} queued`, 'info');
  const done = runDone;
  runDone = null;
  done?.();
}

export function stopRun() {
  if (!S().running) return;
  runId++;
  sim.running = false;
  if (S().bench.running) benchCancelled = true;
  store.set({ running: false, conditions: null });
  log('Run stopped', 'info');
  const done = runDone;
  runDone = null;
  done?.();
}

export async function runBenchmark() {
  if (S().bench.running) return;
  benchCancelled = false;
  store.set({ bench: { running: true, step: 'Starting' }, autoActions: true, speed: 2 });
  for (const mode of ['reactive', 'predictive'] as Mode[]) {
    if (benchCancelled) break;
    store.set({ mode, bench: { running: true, step: mode === 'reactive' ? 'Run 1 of 2: reactive baseline' : 'Run 2 of 2: predictive (WebPulse on)' } });
    const done = new Promise<void>((r) => (runDone = r));
    await startRun();
    await done;
  }
  store.set({ bench: { running: false, step: benchCancelled ? 'Benchmark cancelled' : 'Benchmark complete' } });
}

export function setMode(mode: Mode) {
  if (S().running) stopRun();
  policyEngine.reset();
  store.set({ mode, netState: 'GOOD', policy: policyFor('GOOD', mode) });
  log(mode === 'predictive' ? 'Mode → Predictive (WebPulse on)' : 'Mode → Reactive baseline (prediction off)', 'info');
}

/** One click from the hero: the tunnel scenario, predictive mode, scripted user, 2x speed. */
export async function startDemo() {
  if (S().bench.running) return;
  if (S().mode !== 'predictive') setMode('predictive');
  store.set({ scenarioId: 'tunnel', speed: 2, autoActions: true });
  await startRun();
}

export function setView(view: View) {
  try {
    localStorage.setItem('webpulse-view', view);
  } catch {
    /* ignore */
  }
  store.set({ view });
}

export const setScenario = (scenarioId: string) => store.set({ scenarioId });
export const setSpeed = (speed: number) => store.set({ speed });
export const setAutoActions = (autoActions: boolean) => store.set({ autoActions });
export const closeDetail = () => store.set({ detail: null });
export function clearResults() {
  localStorage.removeItem(RESULTS_KEY);
  store.set({ results: [] });
}
export function resetModel() {
  predictor.resetModel();
  store.set({ modelUpdates: 0 });
  log('Prediction model reset to its starting weights', 'info');
}

/** effectiveType shown in the panel: simulated during a scenario, real otherwise. */
export function currentEct(s: AppState) {
  if (s.conditions) return simulatedEct(s.conditions.kbps, s.conditions.offline);
  return s.netInfo?.effectiveType ?? 'n/a';
}
