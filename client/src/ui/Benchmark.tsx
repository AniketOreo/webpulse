import { clearResults, runBenchmark, stopRun, type AppState } from '../pulse/engine';
import { scenarioById } from '../pulse/scenarios';
import type { BenchResult, RunMetrics } from '../pulse/types';
import { kb, median, percentile } from './theme';

interface Metric {
  label: string;
  better: 'lower' | 'higher';
  value: (m: RunMetrics) => number;
  format: (v: number) => string;
}

const lead = (m: RunMetrics) =>
  m.firstDegradedT != null && m.firstWarningT != null && m.firstWarningT < m.firstDegradedT ? m.firstDegradedT - m.firstWarningT : 0;

const METRICS: Metric[] = [
  { label: 'Failed user actions', better: 'lower', value: (m) => m.actionsFailed, format: (v) => `${v}` },
  { label: 'Median wait per action', better: 'lower', value: (m) => median(m.waits), format: (v) => `${v.toFixed(1)} s` },
  { label: 'Slowest 5% of actions (p95)', better: 'lower', value: (m) => percentile(m.waits, 95), format: (v) => `${v.toFixed(1)} s` },
  { label: 'Data uploaded', better: 'lower', value: (m) => m.bytesUp, format: (v) => kb(v) },
  { label: 'Images that failed to load', better: 'lower', value: (m) => m.imagesFailed, format: (v) => `${v}` },
  { label: 'Warning before degradation', better: 'higher', value: lead, format: (v) => `${Math.round(v)} s` },
];

const latest = (results: BenchResult[], scenarioId: string, mode: string) =>
  [...results].reverse().find((r) => r.scenarioId === scenarioId && r.mode === mode);

function pctChange(a: number, b: number) {
  if (a === 0) return null;
  return Math.round(((a - b) / a) * 100);
}

export function Benchmark({ s }: { s: AppState }) {
  const scenario = scenarioById(s.scenarioId);
  const reactive = latest(s.results, s.scenarioId, 'reactive');
  const predictive = latest(s.results, s.scenarioId, 'predictive');
  const both = reactive && predictive;

  const headline: string[] = [];
  if (both) {
    const failed = pctChange(reactive.metrics.actionsFailed, predictive.metrics.actionsFailed);
    if (failed != null) headline.push(`${failed}% fewer failed actions`);
    const wait = pctChange(median(reactive.metrics.waits), median(predictive.metrics.waits));
    if (wait != null && wait > 0) headline.push(`${wait}% shorter median wait`);
    const up = pctChange(reactive.metrics.bytesUp, predictive.metrics.bytesUp);
    if (up != null && up > 0) headline.push(`${up}% less data uploaded`);
    const l = lead(predictive.metrics);
    if (l > 0) headline.push(`${Math.round(l)}s of warning`);
  }
  const pm = predictive?.metrics;
  const precision = pm && pm.tp + pm.fp > 0 ? pm.tp / (pm.tp + pm.fp) : null;
  const recall = pm && pm.tp + pm.fn > 0 ? pm.tp / (pm.tp + pm.fn) : null;

  return (
    <section id="bench" className="card">
      <div className="card-head">
        <div>
          <h2>Benchmark: reactive vs predictive</h2>
          <p className="small muted" style={{ margin: '4px 0 0' }}>
            Scenario: {scenario.name}. Both runs use the same network script and the same scripted user actions at 2× speed.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {s.bench.running ? (
            <button type="button" className="btn" onClick={stopRun}>Cancel benchmark</button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={s.running} onClick={() => void runBenchmark()}>Run benchmark (2 runs, ~1 min)</button>
          )}
          <button type="button" className="btn" disabled={s.bench.running || !s.results.length} onClick={clearResults}>Clear results</button>
        </div>
      </div>
      {s.bench.step && <p className="small mono" style={{ margin: '0 0 14px' }} aria-live="polite">{s.bench.step}</p>}

      {!reactive && !predictive ? (
        <div className="empty">No results for this scenario yet. Run the benchmark, or run the scenario once in each mode.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {headline.length > 0 && <p className="headline">Predictive mode: {headline.join(' · ')}</p>}
          {METRICS.map((metric) => {
            const rv = reactive ? metric.value(reactive.metrics) : null;
            const pv = predictive ? metric.value(predictive.metrics) : null;
            const max = Math.max(rv ?? 0, pv ?? 0) || 1;
            return (
              <div className="bench-row" key={metric.label}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>
                  {metric.label}
                  <div className="xs muted" style={{ fontWeight: 400 }}>{metric.better} is better</div>
                </div>
                <div className="bench-bars">
                  {[['Reactive', rv, '#94A3B8'], ['Predictive', pv, '#1D4ED8']].map(([who, v, color]) => (
                    <div className="bench-bar" key={who as string}>
                      <span className="who">{who as string}</span>
                      <div className="track"><div style={{ width: `${v == null ? 0 : Math.max(1, ((v as number) / max) * 100)}%`, background: color as string }} /></div>
                      <span className="val">{v == null ? 'not run' : metric.format(v as number)}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {pm && (
            <p className="small muted" style={{ margin: 0 }}>
              Prediction quality in the predictive run (per-second calls made while the network was still fine):
              precision {precision == null ? 'n/a' : `${Math.round(precision * 100)}%`}, recall {recall == null ? 'n/a' : `${Math.round(recall * 100)}%`}.
              {' '}{pm.prefetched} assets prefetched, {pm.deferred} background calls deferred, {kb(pm.bytesSaved)} saved by compression.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
