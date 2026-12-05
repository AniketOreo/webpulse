import { currentEct, resetModel, type AppState } from '../pulse/engine';
import { describePolicy } from '../pulse/policy';
import { THRESHOLD_MS } from '../pulse/predictor';
import { kb, LOG_COLOR, STATE_STYLE } from './theme';

const W = 700;
const TOP = 16;
const BOT = 200;
const LEFT = 52;
const RIGHT = 690;
const YMAX = 2500;

export function MonitorChart({ s }: { s: AppState }) {
  const span = 75; // 60s of history + 15s of forecast
  const xmin = Math.max(0, Math.floor(s.t) - 60);
  const X = (t: number) => LEFT + ((t - xmin) / span) * (RIGHT - LEFT);
  const Y = (ms: number) => BOT - (Math.min(ms, YMAX) / YMAX) * (BOT - TOP);
  const samples = s.samples.filter((x) => x.t >= xmin);

  const segments: string[] = [];
  let cur: string[] = [];
  for (const x of samples) {
    if (x.ok && x.rtt != null) cur.push(`${X(x.t).toFixed(1)},${Y(x.rtt).toFixed(1)}`);
    else if (cur.length) {
      segments.push(cur.join(' '));
      cur = [];
    }
  }
  if (cur.length) segments.push(cur.join(' '));
  const fails = samples.filter((x) => !x.ok);
  const last = samples.at(-1);
  const forecast = s.mode === 'predictive' && s.prediction && last
    ? s.prediction.forecast.map((f) => `${X(last.t + f.h).toFixed(1)},${Y(f.rtt).toFixed(1)}`).join(' ')
    : '';
  const xTicks: number[] = [];
  for (let t = Math.ceil(xmin / 10) * 10; t <= xmin + span; t += 10) xTicks.push(t);

  return (
    <svg className="chart" viewBox={`0 0 ${W} 230`} role="img" aria-label="Round-trip time over the last 60 seconds with a 15 second forecast">
      {[0, 500, 1000, 1500, 2000, 2500].map((v) => (
        <g key={v}>
          <line x1={LEFT} x2={RIGHT} y1={Y(v)} y2={Y(v)} stroke={v === 0 ? '#CBD5E1' : '#EEF0F3'} />
          <text x={LEFT - 6} y={Y(v) + 4} textAnchor="end" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="#4B5563">{v === 2500 ? 'fail' : v}</text>
        </g>
      ))}
      {xTicks.map((t) => (
        <text key={t} x={X(t)} y={220} textAnchor="middle" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="#4B5563">{t}s</text>
      ))}
      {fails.map((f) => <rect key={f.t} x={X(f.t - 0.5)} y={TOP} width={X(1) - X(0)} height={BOT - TOP} fill="#E5E7EB" />)}
      <line x1={LEFT} x2={RIGHT} y1={Y(THRESHOLD_MS)} y2={Y(THRESHOLD_MS)} stroke="#B91C1C" strokeWidth="1.5" strokeDasharray="2 4" />
      {segments.map((pts, i) => <polyline key={i} points={pts} fill="none" stroke="#1D4ED8" strokeWidth="2.5" strokeLinejoin="round" />)}
      {forecast && <polyline points={forecast} fill="none" stroke="#B45309" strokeWidth="2.5" strokeDasharray="6 5" />}
      {last && <line x1={X(last.t)} x2={X(last.t)} y1={TOP - 4} y2={BOT} stroke="#111827" />}
    </svg>
  );
}

export function MonitorCard({ s }: { s: AppState }) {
  const last = [...s.samples].reverse().find((x) => x.ok);
  const lastAny = s.samples.at(-1);
  const recent = s.samples.slice(-10);
  const loss = recent.length ? Math.round((recent.filter((x) => !x.ok).length / recent.length) * 100) : 0;
  return (
    <section id="monitor" className="card grow">
      <div className="card-head">
        <h2>Network monitor: round-trip time (ms)</h2>
        <div className="legend">
          <span><span style={{ width: 16, height: 3, background: '#1D4ED8' }} />Measured</span>
          <span><span style={{ width: 16, borderTop: '3px dashed #B45309' }} />Forecast (+15s)</span>
          <span><span style={{ width: 16, borderTop: '2px dotted #B91C1C' }} />Degraded above {THRESHOLD_MS} ms</span>
          <span><span style={{ width: 12, height: 12, background: '#E5E7EB' }} />Probe failed</span>
        </div>
      </div>
      <MonitorChart s={s} />
      <div className="tiles">
        <div className="tile"><div className="tile-label">RTT now</div><div className="tile-value">{lastAny && !lastAny.ok ? 'failed' : last?.rtt != null ? `${Math.round(last.rtt)} ms` : '…'}</div></div>
        <div className="tile"><div className="tile-label">Throughput</div><div className="tile-value">{s.kbps != null ? `${(s.kbps / 1000).toFixed(1)} Mbps` : '…'}</div></div>
        <div className="tile"><div className="tile-label">Probe loss (10s)</div><div className="tile-value">{loss}%</div></div>
        <div className="tile"><div className="tile-label">effectiveType</div><div className="tile-value">{currentEct(s)}</div></div>
      </div>
    </section>
  );
}

export function PredictionCard({ s }: { s: AppState }) {
  const p = s.prediction;
  const on = s.mode === 'predictive';
  const prob = on && p ? p.p : 0;
  const color = prob > 0.5 ? '#B45309' : '#0F766E';
  let eta = 'No degradation expected';
  if (!on) eta = 'Prediction disabled (baseline)';
  else if (s.netState === 'OFFLINE') eta = 'Offline now';
  else if (s.netState === 'DEGRADED') eta = 'Degraded now';
  else if (p && prob > 0.5) eta = p.eta != null && p.eta > 0 && p.eta <= p.horizon ? `Degradation in ~${Math.max(1, Math.round(p.eta))}s` : `Degradation within ${p.horizon}s`;
  return (
    <section className="card" aria-label="Prediction">
      <h2>Prediction · {p?.horizon ?? 15}s horizon</h2>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 12 }}>
        <span className="risk-num" style={{ color: on ? color : '#4B5563' }}>{on ? `${Math.round(prob * 100)}%` : 'Off'}</span>
        <span className="small muted">chance of degradation</span>
      </div>
      <div className="bar"><div style={{ width: `${Math.round(prob * 100)}%`, background: color }} /></div>
      <div style={{ marginTop: 12, fontSize: 14 }}>Expected: <strong>{eta}</strong></div>
      <dl className="dl">
        <dt>RTT trend</dt><dd>{p ? `${p.trend >= 0 ? '+' : ''}${Math.round(p.trend)} ms/s` : '…'}</dd>
        <dt>Forecast at +{p?.horizon ?? 15}s</dt><dd>{p ? `${Math.round(p.forecast.at(-1)!.rtt)} ms` : '…'}</dd>
        <dt>Jitter</dt><dd>{p ? `${Math.round(p.jitter)} ms` : '…'}</dd>
        <dt>Model</dt><dd style={{ fontFamily: 'inherit' }}>Holt forecast + online logistic regression · {s.modelUpdates} updates</dd>
      </dl>
      <button type="button" className="btn" style={{ marginTop: 12, minHeight: 36, fontSize: 13 }} onClick={resetModel}>Reset learned model</button>
    </section>
  );
}

export function ImpactCard({ s }: { s: AppState }) {
  const m = s.metrics;
  let lead = '—';
  if (m.firstDegradedT != null) {
    lead = m.firstWarningT != null && m.firstWarningT < m.firstDegradedT ? `${Math.round(m.firstDegradedT - m.firstWarningT)} s` : '0 s';
  } else if (m.firstWarningT != null) lead = `warned at ${Math.round(m.firstWarningT)}s`;
  const tiles = [
    ['Warning before degradation', lead],
    ['Failed user actions', String(m.actionsFailed)],
    ['Saved by compression', kb(m.bytesSaved)],
    ['Prefetched assets', String(m.prefetched)],
    ['Deferred background calls', String(m.deferred)],
    ['Waiting in outbox', String(s.outboxCount)],
  ];
  return (
    <section className="card impact" aria-label="Impact this run">
      {tiles.map(([label, value]) => (
        <div key={label}><div className="xs muted">{label}</div><div className="impact-value">{value}</div></div>
      ))}
    </section>
  );
}

export function PolicyCard({ s }: { s: AppState }) {
  const st = STATE_STYLE[s.netState];
  const rows = describePolicy(s.policy, s.netState);
  return (
    <section id="policy" className="card grow">
      <div className="card-head">
        <h2>Active adaptation policy</h2>
        <span className="xs mono" style={{ color: st.fg }}>{s.mode === 'predictive' ? 'WebPulse' : 'Baseline'} · {st.label}</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">Dimension</th><th scope="col">Current behaviour</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.dim}>
                <td style={{ fontWeight: 500 }}>{r.dim}</td>
                <td className="mono" style={{ fontSize: 13, color: s.netState === 'GOOD' ? '#111827' : st.fg }}>{r.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="xs muted" style={{ margin: '10px 0 0' }}>
        Last sync {s.lastSyncT != null ? `at t=${Math.floor(s.lastSyncT)}s` : 'pending'} · {s.syncCount} syncs this run · {kb(s.metrics.bytesUp)} up · {kb(s.metrics.bytesDown)} down
      </p>
    </section>
  );
}

export function LogCard({ s }: { s: AppState }) {
  return (
    <section className="card side" aria-label="Adaptation log" style={{ gap: 12 }}>
      <h2>Adaptation log</h2>
      <ol className="log">
        {s.log.map((e) => (
          <li key={e.id}>
            <span className="dot" style={{ background: LOG_COLOR[e.kind] }} />
            <time>t+{e.t}s</time>
            <span>{e.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
