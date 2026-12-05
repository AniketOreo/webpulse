// Network simulator: every request the app makes goes through simFetch, which imposes the
// current scenario's latency, bandwidth, packet loss and outages on top of the real network.
import type { Conditions } from './types';
import type { Scenario } from './scenarios';

export type FailReason = 'offline' | 'lost' | 'timeout' | 'network' | 'http';

export class NetError extends Error {
  constructor(public reason: FailReason, message?: string) {
    super(message ?? reason);
  }
}

export const sim = {
  scenario: null as Scenario | null,
  running: false,
  t: 0, // scenario seconds
  speed: 1,
  conditions(): Conditions | null {
    return this.scenario && this.running ? this.scenario.at(this.t) : null;
  },
};

/** Traffic counters for the current run. */
export const traffic = { up: 0, down: 0, failed: 0, requests: 0 };
export function resetTraffic() {
  traffic.up = 0;
  traffic.down = 0;
  traffic.failed = 0;
  traffic.requests = 0;
}

/** Sleep for a duration given in scenario milliseconds. */
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms) / sim.speed));

function bodySize(body: BodyInit | null | undefined): number {
  if (!body) return 0;
  if (typeof body === 'string') return new TextEncoder().encode(body).length;
  if (body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  return 0;
}

function fail(reason: FailReason, message?: string): never {
  traffic.failed++;
  throw new NetError(reason, message);
}

export interface SimInit extends RequestInit {
  /** Give up after this many scenario milliseconds. */
  timeout?: number;
}


const timings = new WeakMap<Response, number>();

/**
 * How long a response took in scenario time: simulated delays at scenario scale plus the
 * real network time unscaled, since the real network is not sped up with the scenario.
 */
export const elapsedOf = (res: Response) => timings.get(res) ?? 0;

export async function simFetch(url: string, init: SimInit = {}): Promise<Response> {
  const timeout = init.timeout ?? 8000;
  let simulated = 0; // scenario ms of imposed delay so far
  let realMs = 0;
  const elapsed = () => simulated + realMs;
  const wait = async (ms: number) => {
    await sleep(ms);
    simulated += Math.max(0, ms);
  };
  const up = bodySize(init.body);
  traffic.requests++;
  traffic.up += up;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    await wait(20);
    fail('offline', 'browser reports offline');
  }

  const c = sim.conditions();
  let rtt = 0;
  if (c) {
    if (c.offline) {
      await wait(30);
      fail('offline');
    }
    rtt = c.rtt * (0.9 + Math.random() * 0.2);
    if (Math.random() < c.loss) {
      await wait(Math.min(timeout, rtt * 3 + 1000));
      fail('lost', 'request dropped');
    }
    const before = rtt / 2 + (up * 8) / Math.max(1, c.kbps);
    if (before > timeout) {
      await wait(timeout);
      fail('timeout');
    }
    await wait(before);
    if (sim.conditions()?.offline) fail('offline');
  }

  const controller = new AbortController();
  const realTimer = setTimeout(() => controller.abort(), Math.max(1, timeout - elapsed()));
  const realStart = performance.now();
  let res: Response;
  let buf: ArrayBuffer;
  try {
    res = await fetch(url, { ...init, signal: controller.signal });
    buf = await res.arrayBuffer();
  } catch {
    clearTimeout(realTimer);
    realMs = performance.now() - realStart;
    return fail(elapsed() >= timeout ? 'timeout' : 'network');
  }
  clearTimeout(realTimer);
  realMs = performance.now() - realStart;
  traffic.down += buf.byteLength;

  const c2 = sim.conditions();
  if (c2) {
    if (c2.offline) fail('offline');
    const after = rtt / 2 + (buf.byteLength * 8) / Math.max(1, c2.kbps);
    const remaining = timeout - elapsed();
    if (after > remaining) {
      await wait(remaining);
      fail('timeout');
    }
    await wait(after);
    if (sim.conditions()?.offline) fail('offline');
  }

  if (!res.ok) fail('http', `HTTP ${res.status}`);
  const out = new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers });
  timings.set(out, elapsed());
  return out;
}
