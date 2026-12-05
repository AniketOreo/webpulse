// Policy engine: a state machine with hysteresis that turns measurements and the prediction
// into a network state, and maps each state to concrete behaviour for every adapter.
import { THRESHOLD_MS } from './predictor';
import type { Mode, NetState, Policy, Prediction, Sample } from './types';

export const RANK: Record<NetState, number> = { GOOD: 0, AT_RISK: 1, DEGRADED: 2, OFFLINE: 3 };

export class PolicyEngine {
  state: NetState = 'GOOD';
  private betterStreak = 0;

  reset() {
    this.state = 'GOOD';
    this.betterStreak = 0;
  }

  evaluate(samples: Sample[], pred: Prediction, mode: Mode, browserOnline: boolean) {
    const last10 = samples.slice(-10);
    let fails = 0;
    for (let i = samples.length - 1; i >= 0 && !samples[i].ok; i--) fails++;
    const recentOk = samples.slice(-3).filter((s) => s.ok && s.rtt != null).map((s) => s.rtt as number);
    const avg = recentOk.reduce((a, b) => a + b, 0) / Math.max(1, recentOk.length);
    const loss = last10.filter((s) => !s.ok).length / Math.max(1, last10.length);

    let target: NetState = 'GOOD';
    if (!browserOnline || fails >= 2) target = 'OFFLINE';
    else if (fails === 1 || (recentOk.length > 0 && avg > THRESHOLD_MS) || loss >= 0.3) target = 'DEGRADED';
    else if (mode === 'predictive') {
      // Enter at p >= 0.55, leave below 0.4, so the state does not flap.
      const threshold = this.state === 'AT_RISK' ? 0.4 : 0.55;
      if (pred.p >= threshold) target = 'AT_RISK';
    }

    const prev = this.state;
    if (RANK[target] > RANK[this.state]) {
      this.state = target; // get worse immediately
      this.betterStreak = 0;
    } else if (RANK[target] < RANK[this.state]) {
      this.betterStreak++; // recover only after 3 good readings in a row
      if (this.betterStreak >= 3) {
        this.state = target;
        this.betterStreak = 0;
      }
    } else this.betterStreak = 0;

    return { state: this.state, prev, changed: prev !== this.state };
  }
}

const PREDICTIVE: Record<NetState, Policy> = {
  GOOD: { prefetch: 'lazy', api: 'direct', syncEvery: 3, media: 'hd', compress: false, trim: false, cache: 'network-first', compute: 'server', deferBackground: false, outboxFallback: true },
  AT_RISK: { prefetch: 'aggressive', api: 'defer-background', syncEvery: 8, media: 'md', compress: true, trim: false, cache: 'stale-while-revalidate', compute: 'server-warm', deferBackground: true, outboxFallback: true },
  DEGRADED: { prefetch: 'critical', api: 'queue', syncEvery: 20, media: 'ld', compress: true, trim: true, cache: 'cache-first', compute: 'local', deferBackground: true, outboxFallback: true },
  OFFLINE: { prefetch: 'none', api: 'outbox', syncEvery: null, media: 'ld', compress: true, trim: true, cache: 'cache-only', compute: 'local', deferBackground: true, outboxFallback: true },
};

// The baseline is a conventional app: it talks to the network directly, has no queue or
// prefetching, and only lowers media quality after it notices things are slow.
const REACTIVE_BASE: Policy = { prefetch: 'lazy', api: 'direct-no-queue', syncEvery: 3, media: 'hd', compress: false, trim: false, cache: 'network-only', compute: 'server', deferBackground: false, outboxFallback: false };

export function policyFor(state: NetState, mode: Mode): Policy {
  if (mode === 'predictive') return PREDICTIVE[state];
  if (state === 'DEGRADED') return { ...REACTIVE_BASE, media: 'ld' };
  if (state === 'OFFLINE') return { ...REACTIVE_BASE, media: 'ld', api: 'failing' };
  return REACTIVE_BASE;
}

const LABELS = {
  prefetch: { lazy: 'Lazy load on demand', aggressive: 'Prefetching next page, details, images', critical: 'Critical requests only', none: 'Cache only' },
  api: { direct: 'Direct · outbox on failure', 'direct-no-queue': 'Direct (no queue)', 'defer-background': 'Background calls deferred', queue: 'Writes queued · flushed in background', outbox: 'Outbox in IndexedDB', failing: 'Failing (no outbox)' },
  media: { hd: 'HD 960×540', md: 'Medium 480×270', ld: 'Low 240×135' },
  cache: { 'network-only': 'Network only', 'network-first': 'Network-first', 'stale-while-revalidate': 'Stale-while-revalidate', 'cache-first': 'Cache-first', 'cache-only': 'Cache-only' },
  compute: { server: 'Server', 'server-warm': 'Server · Web Worker warmed up', local: 'Web Worker (on device)' },
} as const;

const PLAIN = {
  prefetch: { lazy: 'Loads things when you open them', aggressive: 'Saving what you will need next', critical: 'Only what is on screen', none: 'Saved copies only' },
  api: {
    direct: 'Sends right away, keeps a backup if it fails',
    'direct-no-queue': 'Sends right away, no backup if it fails',
    'defer-background': 'Important things first, extras wait',
    queue: 'Saves your changes here first, sends when it can',
    outbox: 'Keeping your changes safe on this device',
    failing: 'Failing, and nothing is kept',
  },
  media: { hd: 'Full quality', md: 'Medium quality', ld: 'Small and fast' },
  cache: {
    'network-only': 'Always asks the server',
    'network-first': 'Asks the server, saved copy as backup',
    'stale-while-revalidate': 'Saved copy at once, refreshed quietly',
    'cache-first': 'Saved copies first',
    'cache-only': 'Saved copies only',
  },
  compute: { server: 'On the server', 'server-warm': 'On the server, this device ready to take over', local: 'On this device' },
} as const;

/** The same seven dimensions in everyday words, for the Simple view. */
export function describePolicyPlain(p: Policy, state: NetState) {
  return [
    { dim: 'Loading content', value: PLAIN.prefetch[p.prefetch] },
    { dim: 'Sending your changes', value: PLAIN.api[p.api] },
    { dim: 'Checking for updates', value: p.syncEvery ? `Every ${p.syncEvery} seconds${p.syncEvery > 3 ? ', only what changed' : ''}` : 'Paused until signal returns' },
    { dim: 'Photo quality', value: state === 'OFFLINE' && p.cache === 'cache-only' ? 'Whatever is already saved' : PLAIN.media[p.media] },
    { dim: 'Upload size', value: p.compress ? (p.trim ? 'Shrunk to about a tenth' : 'Shrunk to about a third') : 'Normal size' },
    { dim: 'Saved copies', value: PLAIN.cache[p.cache] },
    { dim: 'Heavy work runs', value: PLAIN.compute[p.compute] },
  ];
}

export function describePolicy(p: Policy, state: NetState) {
  return [
    { dim: 'Resource loading', value: LABELS.prefetch[p.prefetch] },
    { dim: 'API calls', value: LABELS.api[p.api] },
    { dim: 'Sync frequency', value: p.syncEvery ? `Every ${p.syncEvery}s${p.syncEvery > 3 ? ' · deltas only' : ''}` : 'Paused · replay on reconnect' },
    { dim: 'Media quality', value: state === 'OFFLINE' && p.cache === 'cache-only' ? 'Cached copies only' : LABELS.media[p.media] },
    { dim: 'Data compression', value: p.compress ? (p.trim ? 'gzip + downsampled sensor log' : 'gzip for payloads > 1 KB') : 'Off' },
    { dim: 'Caching', value: LABELS.cache[p.cache] },
    { dim: 'Computation location', value: LABELS.compute[p.compute] },
  ];
}
