// Connectivity predictor.
// 1. Holt's double exponential smoothing tracks RTT level and trend and forecasts RTT `horizon` seconds ahead.
// 2. A logistic model turns the forecast, trend, jitter, loss and throughput drop into P(degradation within horizon).
// 3. The model learns online: `horizon` seconds after each prediction the real outcome is known and becomes a label.
import type { Prediction, Sample } from './types';

export const THRESHOLD_MS = 800; // RTT above this counts as degraded
const FAIL_RTT = 2500; // a failed probe is treated as this RTT
const FEATURES = ['bias', 'forecast', 'trend', 'jitter', 'loss', 'throughput drop', 'effectiveType drop'];
const DEFAULT_W = [-3.6, 1.6, 1.0, 0.8, 4.0, 1.5, 1.0];
const STORAGE_KEY = 'webpulse-model-v1';

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class Predictor {
  horizon = 15;
  alpha = 0.5;
  beta = 0.3;
  lr = 0.05;
  w: number[] = loadWeights();
  updates = 0;
  onLabel: ((predicted: boolean, actual: boolean) => void) | null = null;

  private L: number | null = null;
  private T = 0;
  private recent: Sample[] = [];
  private kbpsEwma: number | null = null;
  private kbpsBase: number | null = null;
  private ectDropUntil = -1;
  private pending: { t: number; x: number[]; p: number; wasBad: boolean }[] = [];
  private badTimes: number[] = [];

  static featureNames = FEATURES;

  reset() {
    this.L = null;
    this.T = 0;
    this.recent = [];
    this.kbpsEwma = null;
    this.kbpsBase = null;
    this.ectDropUntil = -1;
    this.pending = [];
    this.badTimes = [];
  }

  resetModel() {
    this.w = DEFAULT_W.slice();
    this.updates = 0;
    saveWeights(this.w);
  }

  noteThroughput(kbps: number) {
    this.kbpsEwma = this.kbpsEwma == null ? kbps : 0.5 * kbps + 0.5 * this.kbpsEwma;
    this.kbpsBase = Math.max(this.kbpsEwma, (this.kbpsBase ?? this.kbpsEwma) * 0.98);
  }

  noteEctDrop(t: number) {
    this.ectDropUntil = t + 10;
  }

  update(s: Sample): Prediction {
    const x = s.ok && s.rtt != null ? s.rtt : FAIL_RTT;
    if (this.L == null) {
      this.L = x;
      this.T = 0;
    } else {
      const prev = this.L;
      this.L = this.alpha * x + (1 - this.alpha) * (this.L + this.T);
      this.T = this.beta * (this.L - prev) + (1 - this.beta) * this.T;
    }
    this.recent.push(s);
    if (this.recent.length > 10) this.recent.shift();

    const okRtts = this.recent.filter((r) => r.ok && r.rtt != null).map((r) => r.rtt as number);
    const mean = okRtts.reduce((a, b) => a + b, 0) / Math.max(1, okRtts.length);
    const jitter = okRtts.length > 1 ? Math.sqrt(okRtts.reduce((a, b) => a + (b - mean) ** 2, 0) / okRtts.length) : 0;
    const loss = this.recent.filter((r) => !r.ok).length / this.recent.length;
    const H = this.horizon;
    const forecastH = Math.max(0, this.L + this.T * H);
    const kbpsDrop = this.kbpsEwma != null && this.kbpsBase ? clamp(1 - this.kbpsEwma / this.kbpsBase, 0, 1) : 0;

    const features = [
      1,
      clamp(forecastH / THRESHOLD_MS, 0, 4),
      clamp(this.T / 50, -2, 4),
      clamp(jitter / 200, 0, 3),
      loss,
      kbpsDrop,
      s.t < this.ectDropUntil ? 1 : 0,
    ];
    const p = sigmoid(dot(this.w, features));

    // Online learning from outcomes that are now known.
    const bad = !s.ok || (s.rtt ?? 0) > THRESHOLD_MS;
    if (bad) this.badTimes.push(s.t);
    this.pending.push({ t: s.t, x: features, p, wasBad: bad });
    while (this.pending.length && this.pending[0].t + H <= s.t) {
      const item = this.pending.shift()!;
      const y = this.badTimes.some((bt) => bt > item.t && bt <= item.t + H) ? 1 : 0;
      const pNow = sigmoid(dot(this.w, item.x));
      for (let i = 0; i < this.w.length; i++) this.w[i] = clamp(this.w[i] + this.lr * (y - pNow) * item.x[i], -8, 8);
      this.updates++;
      if (!item.wasBad) this.onLabel?.(item.p >= 0.55, y === 1);
    }
    this.badTimes = this.badTimes.filter((bt) => bt > s.t - H - 2);
    if (this.updates % 10 === 0) saveWeights(this.w);

    let eta: number | null = null;
    if (this.L >= THRESHOLD_MS) eta = 0;
    else if (this.T > 1) eta = (THRESHOLD_MS - this.L) / this.T;

    const forecast = [];
    for (let h = 0; h <= H; h++) forecast.push({ h, rtt: clamp(this.L + this.T * h, 0, 3000) });

    return { p, horizon: H, level: this.L, trend: this.T, forecast, eta, jitter, loss, kbps: this.kbpsEwma, features };
  }
}

function dot(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function loadWeights(): number[] {
  try {
    const w = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Array.isArray(w) && w.length === DEFAULT_W.length) return w;
  } catch {
    /* ignore */
  }
  return DEFAULT_W.slice();
}

function saveWeights(w: number[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(w));
  } catch {
    /* ignore */
  }
}
