import { clearResults, runBenchmark, stopRun, type AppState } from '../pulse/engine';
import { scenarioById } from '../pulse/scenarios';
import type { BenchResult, RunMetrics } from '../pulse/types';
import { kb, median, percentile } from './theme';
import { pick, Term } from './Term';

interface Metric {
  simple: string;
  technical: string;
  tip: string;
  better: 'lower' | 'higher';
  value: (m: RunMetrics) => number;
  format: (v: number) => string;
}

const secs = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`);

const lead = (m: RunMetrics) =>
  m.firstDegradedT != null && m.firstWarningT != null && m.firstWarningT < m.firstDegradedT ? m.firstDegradedT - m.firstWarningT : 0;

const METRICS: Metric[] = [
  { simple: 'Actions that failed', technical: 'Failed user actions', tip: 'Opening, sending or loading that did not work for the user.', better: 'lower', value: (m) => m.actionsFailed, format: (v) => `${v}` },
  { simple: 'Typical wait', technical: 'Median wait per action', tip: 'Half of all actions finished faster than this.', better: 'lower', value: (m) => median(m.waits), format: secs },
  { simple: 'Worst waits', technical: 'p95 wait', tip: 'The slowest 5% of actions took at least this long.', better: 'lower', value: (m) => percentile(m.waits, 95), format: secs },
  { simple: 'Data sent', technical: 'Bytes uploaded', tip: 'Everything the app uploaded during the run.', better: 'lower', value: (m) => m.bytesUp, format: (v) => kb(v) },
  { simple: 'Warning before trouble', technical: 'Lead time before degradation', tip: 'Seconds between the first warning and the signal actually going bad.', better: 'higher', value: lead, format: (v) => `${Math.round(v)} s` },
];

const latest = (results: BenchResult[], scenarioId: string, mode: string) =>
  [...results].reverse().find((r) => r.scenarioId === scenarioId && r.mode === mode);

function pctChange(a: number, b: number) {
  return a === 0 ? null : Math.round(((a - b) / a) * 100);
}

export function Benchmark({ s }: { s: AppState }) {
  const v = s.view;
  const scenario = scenarioById(s.scenarioId);
  const reactive = latest(s.results, s.scenarioId, 'reactive');
  const predictive = latest(s.results, s.scenarioId, 'predictive');

  let headline = '';
  if (reactive && predictive) {
    const rm = reactive.metrics;
    const pm = predictive.metrics;
    const up = pctChange(rm.bytesUp, pm.bytesUp);
    headline = pick(v,
      `A normal app failed ${rm.actionsFailed} times. WebPulse failed ${pm.actionsFailed} times${up && up > 0 ? `, and sent ${up}% less data` : ''}.`,
      `Failed actions ${rm.actionsFailed} → ${pm.actionsFailed}; p95 wait ${percentile(rm.waits, 95).toFixed(1)}s → ${percentile(pm.waits, 95).toFixed(1)}s${up && up > 0 ? `; ${up}% fewer bytes up` : ''}; ${Math.round(lead(pm))}s lead time.`);
  }
  const pm = predictive?.metrics;
  const precision = pm && pm.tp + pm.fp > 0 ? pm.tp / (pm.tp + pm.fp) : null;
  const recall = pm && pm.tp + pm.fn > 0 ? pm.tp / (pm.tp + pm.fn) : null;

  return (
    <section className="section" id="results" aria-labelledby="results-title">
      <div className="container">
        <div className="section-head">
          <div>
            <h2 id="results-title">{pick(v, 'Does it actually help?', 'Benchmark: reactive vs predictive')}</h2>
            <p>
              {pick(v,
                `We run the same situation (“${scenario.name.toLowerCase()}”) twice with the same person tapping around: once as a normal app, once with WebPulse.`,
                `Scenario “${scenario.name}”: identical network script and scripted user actions, run at 2× speed, reactive first then predictive.`)}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 'var(--s2)', flexWrap: 'wrap' }}>
            {s.bench.running ? (
              <button type="button" className="btn" onClick={stopRun}>Cancel test</button>
            ) : (
              <button type="button" className="btn btn-primary" disabled={s.running} onClick={() => void runBenchmark()}>
                {pick(v, 'Run the test (1 min)', 'Run benchmark')} <span className="arrow" aria-hidden="true">→</span>
              </button>
            )}
            <button type="button" className="btn" disabled={s.bench.running || !s.results.length} onClick={clearResults}>Clear results</button>
          </div>
        </div>

        <div className="card">
          {s.bench.step && <p className="small mute" style={{ marginBottom: 'var(--s4)' }} aria-live="polite">{s.bench.step}</p>}
          {!reactive && !predictive ? (
            <div className="empty">
              {pick(v, 'No results yet. Run the test to see a normal app and WebPulse side by side.', 'No results for this scenario. Run the benchmark or run the scenario once in each mode.')}
            </div>
          ) : (
            <>
              {headline && <p className="headline" style={{ marginBottom: 'var(--s4)' }}>{headline}</p>}
              <div className="bench">
                {METRICS.map((metric) => {
                  const rv = reactive ? metric.value(reactive.metrics) : null;
                  const pv = predictive ? metric.value(predictive.metrics) : null;
                  const max = Math.max(rv ?? 0, pv ?? 0) || 1;
                  const bars: [string, number | null, string][] = [
                    [pick(v, 'Normal app', 'Reactive'), rv, '#a1a1a1'],
                    ['WebPulse', pv, '#0070f3'],
                  ];
                  return (
                    <div className="bench-row" key={metric.technical}>
                      <div>
                        <div style={{ fontWeight: 500 }}><Term tip={metric.tip}>{pick(v, metric.simple, metric.technical)}</Term></div>
                        <div className="caption">{metric.better === 'lower' ? pick(v, 'less is better', 'lower is better') : pick(v, 'more is better', 'higher is better')}</div>
                      </div>
                      <div className="bench-bars">
                        {bars.map(([who, val, color]) => (
                          <div className="bench-bar" key={who}>
                            <span className="who">{who}</span>
                            <div className="bar-track">
                              <div className="bar-fill" style={{ background: color, transform: `scaleX(${val == null ? 0 : Math.max(0.01, val / max)})` }} />
                            </div>
                            <span className="val">{val == null ? pick(v, 'not run', 'n/a') : metric.format(val)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              {pm && (
                <p className="caption" style={{ marginTop: 'var(--s4)' }}>
                  {pick(v,
                    `When WebPulse warned, it was right ${precision == null ? 'n/a' : `${Math.round(precision * 100)}%`} of the time. It saved ${pm.prefetched} things in advance and ${kb(pm.bytesSaved)} of uploads by shrinking them.`,
                    `Prediction precision ${precision == null ? 'n/a' : `${Math.round(precision * 100)}%`}, recall ${recall == null ? 'n/a' : `${Math.round(recall * 100)}%`} (per-second calls while the link was healthy). ${pm.prefetched} assets prefetched, ${pm.deferred} background calls deferred, ${kb(pm.bytesSaved)} saved by compression.`)}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
