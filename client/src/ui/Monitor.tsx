import { useState, type PointerEvent } from 'react';
import { currentEct, resetModel, type AppState } from '../pulse/engine';
import { describePolicy, describePolicyPlain } from '../pulse/policy';
import { THRESHOLD_MS } from '../pulse/predictor';
import { kb } from './theme';
import { pick, Term } from './Term';

const W = 700;
const TOP = 14;
const BOT = 196;
const LEFT = 48;
const RIGHT = 690;
const YMAX = 2500;
const SPAN = 75; // 60s of history + 15s of forecast

export function MonitorChart({ s }: { s: AppState }) {
  const [hoverX, setHoverX] = useState<number | null>(null);
  const xmin = Math.max(0, Math.floor(s.t) - 60);
  const X = (t: number) => LEFT + ((t - xmin) / SPAN) * (RIGHT - LEFT);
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
  for (let t = Math.ceil(xmin / 10) * 10; t <= xmin + SPAN; t += 10) xTicks.push(t);

  // pointer readout: nearest sample to the cursor
  let hovered: (typeof samples)[number] | undefined;
  if (hoverX != null && samples.length) {
    const t = xmin + ((hoverX - LEFT) / (RIGHT - LEFT)) * SPAN;
    hovered = samples.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  }
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    setHoverX(x >= LEFT && x <= RIGHT ? x : null);
  };
  const tipLeft = hovered ? `${(X(hovered.t) / W) * 100}%` : '0';
  const tipText = hovered
    ? hovered.ok && hovered.rtt != null
      ? pick(s.view, `${hovered.t}s in: the server answered in ${(hovered.rtt / 1000).toFixed(2)} s`, `t=${hovered.t}s · RTT ${Math.round(hovered.rtt)} ms`)
      : pick(s.view, `${hovered.t}s in: no answer (connection lost)`, `t=${hovered.t}s · probe failed`)
    : '';

  return (
    <div className="chart-wrap">
      {hovered && <div className="chart-tip" style={{ left: tipLeft }}>{tipText}</div>}
      <svg
        className="chart"
        viewBox={`0 0 ${W} 226`}
        role="img"
        aria-label={pick(s.view, 'How long the server takes to answer, over the last minute, with a 15 second forecast', 'Round-trip time over the last 60 seconds with a 15 second forecast')}
        onPointerMove={onMove}
        onPointerLeave={() => setHoverX(null)}
      >
        {[0, 500, 1000, 1500, 2000, 2500].map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={RIGHT} y1={Y(v)} y2={Y(v)} stroke={v === 0 ? '#d4d4d4' : '#f0f0f0'} />
            <text x={LEFT - 8} y={Y(v) + 4} textAnchor="end" fontSize="11" fill="#666">{v === 2500 ? pick(s.view, 'lost', 'fail') : s.view === 'simple' ? `${v / 1000}s` : v}</text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={X(t)} y={216} textAnchor="middle" fontSize="11" fill="#666">{t}s</text>
        ))}
        {fails.map((f) => <rect key={f.t} x={X(f.t - 0.5)} y={TOP} width={X(1) - X(0)} height={BOT - TOP} fill="#ededed" />)}
        <line x1={LEFT} x2={RIGHT} y1={Y(THRESHOLD_MS)} y2={Y(THRESHOLD_MS)} stroke="#c50000" strokeWidth="1.25" strokeDasharray="3 4" />
        {segments.map((pts, i) => <polyline key={i} points={pts} fill="none" stroke="#0070f3" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />)}
        {forecast && <polyline points={forecast} fill="none" stroke="#c26a0a" strokeWidth="2.25" strokeDasharray="6 5" strokeLinecap="round" />}
        {last && <line x1={X(last.t)} x2={X(last.t)} y1={TOP} y2={BOT} stroke="#171717" strokeWidth="1" />}
        {hovered && (
          <g>
            <line x1={X(hovered.t)} x2={X(hovered.t)} y1={TOP} y2={BOT} stroke="#a1a1a1" strokeDasharray="2 3" />
            {hovered.ok && hovered.rtt != null && <circle cx={X(hovered.t)} cy={Y(hovered.rtt)} r="4.5" fill="#fff" stroke="#0070f3" strokeWidth="2" />}
          </g>
        )}
      </svg>
    </div>
  );
}

export function MonitorCard({ s }: { s: AppState }) {
  const lastOk = [...s.samples].reverse().find((x) => x.ok);
  const lastAny = s.samples.at(-1);
  const recent = s.samples.slice(-10);
  const loss = recent.length ? Math.round((recent.filter((x) => !x.ok).length / recent.length) * 100) : 0;
  const v = s.view;
  return (
    <section className="card main" aria-labelledby="monitor-title" id="monitor">
      <div className="card-head">
        <h3 className="card-title" id="monitor-title">{pick(v, 'How fast the server answers', 'Round-trip time (ms)')}</h3>
        <div className="legend">
          <span><span style={{ width: 16, height: 2, background: '#0070f3' }} />{pick(v, 'Measured', 'Measured')}</span>
          <span><span style={{ width: 16, borderTop: '2px dashed #c26a0a' }} />{pick(v, 'Prediction', 'Forecast +15s')}</span>
          <span><span style={{ width: 16, borderTop: '2px dotted #c50000' }} />{pick(v, 'Too slow above this', `Degraded > ${THRESHOLD_MS} ms`)}</span>
          <span><span style={{ width: 10, height: 10, background: '#ededed' }} />{pick(v, 'No answer', 'Probe failed')}</span>
        </div>
      </div>
      <MonitorChart s={s} />
      <div className="readouts">
        <div className="readout">
          <div className="readout-label"><Term tip="Time for a tiny message to reach the server and come back. Lower is better.">{pick(v, 'Response time', 'RTT')}</Term></div>
          <div className="readout-value">{lastAny && !lastAny.ok ? pick(v, 'No answer', 'failed') : lastOk?.rtt != null ? `${Math.round(lastOk.rtt)} ms` : '…'}</div>
        </div>
        <div className="readout">
          <div className="readout-label"><Term tip="How much data per second the connection can carry, measured every 5 seconds.">{pick(v, 'Download speed', 'Throughput')}</Term></div>
          <div className="readout-value">{s.kbps != null ? `${(s.kbps / 1000).toFixed(1)} Mbps` : '…'}</div>
        </div>
        <div className="readout">
          <div className="readout-label"><Term tip="Share of the last 10 connection checks that got no answer.">{pick(v, 'Checks lost', 'Probe loss (10s)')}</Term></div>
          <div className="readout-value">{loss}%</div>
        </div>
        <div className="readout">
          <div className="readout-label"><Term tip="The browser’s own label for the connection type (Network Information API). Simulated during a scenario.">{pick(v, 'Network type', 'effectiveType')}</Term></div>
          <div className="readout-value">{currentEct(s)}</div>
        </div>
      </div>
    </section>
  );
}

const ARC = Math.PI * 52;

export function PredictionCard({ s }: { s: AppState }) {
  const p = s.prediction;
  const on = s.mode === 'predictive';
  const prob = on && p ? p.p : 0;
  const stroke = prob > 0.55 ? '#c26a0a' : prob > 0.3 ? '#d99a3d' : '#0b7a47';
  const v = s.view;
  let eta = pick(v, 'No trouble expected', 'No degradation forecast');
  if (!on) eta = pick(v, 'Off in a normal app', 'Disabled (baseline)');
  else if (s.netState === 'OFFLINE') eta = pick(v, 'Signal lost now', 'Offline now');
  else if (s.netState === 'DEGRADED') eta = pick(v, 'Signal weak now', 'Degraded now');
  else if (p && prob > 0.5) eta = p.eta != null && p.eta > 0 && p.eta <= p.horizon
    ? pick(v, `Trouble in about ${Math.max(1, Math.round(p.eta))} s`, `ETA ~${Math.max(1, Math.round(p.eta))} s`)
    : pick(v, `Trouble within ${p.horizon} s`, `Within ${p.horizon} s`);

  return (
    <section className="card" aria-labelledby="pred-title">
      <h3 className="card-title" id="pred-title">{pick(v, 'Chance of trouble soon', 'Degradation forecast')}</h3>
      <p className="caption" style={{ marginTop: 2 }}>{pick(v, `In the next ${p?.horizon ?? 15} seconds`, `P(degraded within ${p?.horizon ?? 15}s)`)}</p>
      <div className="gauge">
        <svg width="120" height="68" viewBox="0 0 120 68" aria-hidden="true">
          <path d="M 8 60 A 52 52 0 0 1 112 60" fill="none" stroke="#f0f0f0" strokeWidth="10" strokeLinecap="round" />
          <path className="gauge-arc" d="M 8 60 A 52 52 0 0 1 112 60" fill="none" stroke={on ? stroke : '#d4d4d4'} strokeWidth="10" strokeLinecap="round"
            strokeDasharray={ARC} strokeDashoffset={ARC * (1 - prob)} />
        </svg>
        <div>
          <div className="gauge-num">{on ? `${Math.round(prob * 100)}%` : 'Off'}</div>
          <div className="small" style={{ marginTop: 6, fontWeight: 500 }}>{eta}</div>
        </div>
      </div>
      {v === 'technical' ? (
        <>
          <dl className="kv">
            <dt><Term tip="How fast the response time is rising or falling right now.">RTT trend</Term></dt><dd>{p ? `${p.trend >= 0 ? '+' : ''}${Math.round(p.trend)} ms/s` : '…'}</dd>
            <dt><Term tip="Holt’s double exponential smoothing: follows the level and the trend of the response time and projects it forward.">Forecast at +{p?.horizon ?? 15}s</Term></dt><dd>{p ? `${Math.round(p.forecast.at(-1)!.rtt)} ms` : '…'}</dd>
            <dt><Term tip="How much the response time jumps around between checks.">Jitter</Term></dt><dd>{p ? `${Math.round(p.jitter)} ms` : '…'}</dd>
            <dt><Term tip="A logistic model turns the forecast, trend, jitter, loss and speed drop into a probability. It learns from what actually happens 15 seconds later.">Model updates</Term></dt><dd>{s.modelUpdates}</dd>
          </dl>
          <button type="button" className="btn btn-sm" style={{ marginTop: 'var(--s4)' }} onClick={resetModel}>Reset learned model</button>
        </>
      ) : (
        <p className="small" style={{ marginTop: 'var(--s4)', color: 'var(--body)' }}>
          It watches whether answers are getting slower, how jumpy they are and how many go missing, then learns from what really happens next.
        </p>
      )}
    </section>
  );
}

export function RunSummary({ s }: { s: AppState }) {
  const m = s.metrics;
  const v = s.view;
  let lead = '–';
  if (m.firstDegradedT != null) lead = m.firstWarningT != null && m.firstWarningT < m.firstDegradedT ? `${Math.round(m.firstDegradedT - m.firstWarningT)} s` : '0 s';
  else if (m.firstWarningT != null) lead = pick(v, `warned at ${Math.round(m.firstWarningT)} s`, `t=${Math.round(m.firstWarningT)}s`);
  const rows: [string, string, string][] = [
    [pick(v, 'Warning before trouble', 'Lead time before degradation'), lead, 'Time between the first warning and the moment the signal actually got bad.'],
    [pick(v, 'Your actions that failed', 'Failed user actions'), `${m.actionsFailed} of ${m.actions}`, 'Opening, sending or loading that did not work for the user.'],
    [pick(v, 'Data saved by shrinking', 'Saved by compression'), kb(m.bytesSaved), 'Upload bytes avoided by compressing (and trimming when the signal was weak).'],
    [pick(v, 'Things saved in advance', 'Prefetched assets'), String(m.prefetched), 'Pages, report details and photos downloaded while there was still signal.'],
    [pick(v, 'Extras held back', 'Deferred background calls'), String(m.deferred), 'Unimportant requests postponed so important ones get the bandwidth.'],
    [pick(v, 'Changes waiting to send', 'Outbox pending'), String(s.outboxCount), 'Changes stored on this device, sent automatically once the signal is back.'],
  ];
  return (
    <section className="card" aria-labelledby="sum-title">
      <h3 className="card-title" id="sum-title">{pick(v, 'This run so far', 'Run metrics')}</h3>
      <dl className="kv">
        {rows.map(([label, value, tip]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt><Term tip={tip}>{label}</Term></dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function PolicyCard({ s }: { s: AppState }) {
  const rows = s.view === 'simple' ? describePolicyPlain(s.policy, s.netState) : describePolicy(s.policy, s.netState);
  const changed = s.netState !== 'GOOD';
  return (
    <section className="card main" aria-labelledby="policy-title">
      <div className="card-head">
        <h3 className="card-title" id="policy-title">{pick(s.view, 'What the app is doing right now', 'Active adaptation policy')}</h3>
        <span className={`tag st-${s.netState}`}>{s.mode === 'predictive' ? 'WebPulse' : pick(s.view, 'Normal app', 'Baseline')}</span>
      </div>
      <ul className="policy">
        {rows.map((r) => (
          <li key={r.dim}>
            <span className="dim">{r.dim}</span>
            <span className={`val ${changed ? 'changed' : ''}`} key={r.value}>{r.value}</span>
            {changed ? <span className="caption">{pick(s.view, 'adjusted', 'changed')}</span> : <span className="caption">{pick(s.view, 'normal', 'default')}</span>}
          </li>
        ))}
      </ul>
      <p className="caption num" style={{ marginTop: 'var(--s4)' }}>
        {pick(s.view, 'Data this run', 'Traffic this run')}: {kb(s.metrics.bytesUp)} {pick(s.view, 'sent', 'up')} · {kb(s.metrics.bytesDown)} {pick(s.view, 'received', 'down')} · {s.syncCount} {pick(s.view, 'update checks', 'syncs')}
      </p>
    </section>
  );
}

export function LogCard({ s }: { s: AppState }) {
  return (
    <section className="card aside" aria-labelledby="log-title" style={{ gap: 0 }}>
      <div className="card-head">
        <h3 className="card-title" id="log-title">{pick(s.view, 'What just happened', 'Adaptation log')}</h3>
        <span className="caption">{s.log.length} {pick(s.view, 'events', 'entries')}</span>
      </div>
      <ol className="log">
        {s.log.map((e) => (
          <li key={e.id}>
            <span className={`dot k-${e.kind}`} />
            <time>{e.t}s</time>
            <span>{s.view === 'simple' && e.plain ? e.plain : e.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
