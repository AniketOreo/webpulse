import { SCENARIOS, scenarioById } from '../pulse/scenarios';
import {
  runBenchmark, setAutoActions, setMode, setScenario, setSpeed, setView, startDemo, startRun, stopRun, type AppState,
} from '../pulse/engine';
import type { NetState } from '../pulse/types';
import { HeroScene } from './HeroScene';
import { pick } from './Term';

const STATE_WORDS: Record<NetState, { simple: string; technical: string }> = {
  GOOD: { simple: 'Connection good', technical: 'Good' },
  AT_RISK: { simple: 'Trouble ahead', technical: 'At risk (predicted)' },
  DEGRADED: { simple: 'Weak signal', technical: 'Degraded' },
  OFFLINE: { simple: 'No signal', technical: 'Offline' },
};
export const stateWord = (s: AppState) => STATE_WORDS[s.netState][s.view];

const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' });

export function Nav({ s }: { s: AppState }) {
  return (
    <header className="nav">
      <div className="container nav-inner">
        <a className="brand" href="#top" aria-label="WebPulse, back to top">
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="#171717" />
            <polyline points="5,17 10,17 13,10 18,23 21,14 27,14" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          WebPulse
        </a>
        <nav className="nav-links" aria-label="Sections">
          <a href="#demo">Demo</a>
          <a href="#changes">Changes</a>
          <a href="#app">App</a>
          <a href="#results">Results</a>
        </nav>
        <div className="nav-right">
          <div className="seg" role="group" aria-label="Wording">
            <button type="button" aria-pressed={s.view === 'simple'} onClick={() => setView('simple')}>Simple</button>
            <button type="button" aria-pressed={s.view === 'technical'} onClick={() => setView('technical')}>Technical</button>
          </div>
          <span className={`pill st-${s.netState}`} aria-live="polite">
            <span className="dot" />
            <span className="label-long">{stateWord(s)}</span>
          </span>
        </div>
      </div>
    </header>
  );
}

export function Hero({ s }: { s: AppState }) {
  const latest = (mode: string) => [...s.results].reverse().find((r) => r.scenarioId === 'tunnel' && r.mode === mode);
  const r = latest('reactive');
  const p = latest('predictive');
  const busy = s.running || s.bench.running;

  return (
    <section className="hero" id="top">
      <div className="container hero-grid">
        <div>
          <h1>An app that sees bad signal coming.</h1>
          <p className="hero-lede">
            {pick(s.view,
              'WebPulse checks your connection every second and predicts when it is about to drop. Before it does, the app saves what you will need, shrinks what it sends and keeps your changes safe, so nothing breaks when the signal does.',
              'WebPulse forecasts short-term connectivity from live probes and, before degradation arrives, restructures resource loading, API calls, sync frequency, media quality, compression, caching and computation location.')}
          </p>
          <div className="hero-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { scrollTo('demo'); void startDemo(); }}>
              Watch it predict a drop <span className="arrow" aria-hidden="true">→</span>
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => { scrollTo('results'); void runBenchmark(); }}>
              Compare with a normal app
            </button>
          </div>
          <p className="hero-fact">
            {r && p ? (
              <>
                Last test on this device: a normal app failed <strong className="num">{r.metrics.actionsFailed} of {r.metrics.actions}</strong> actions
                when the signal dropped. With WebPulse, <strong className="num">{p.metrics.actionsFailed}</strong> failed.
              </>
            ) : (
              <>The test takes about a minute: we cut the signal on purpose, once for a normal app and once with WebPulse, and compare.</>
            )}
          </p>
        </div>
        <HeroScene s={s} />
      </div>
    </section>
  );
}

const STEPS = [
  { simple: ['Watching', 'Checks the connection every second.'], technical: ['Monitoring', 'Probes RTT, throughput and loss every second.'] },
  { simple: ['Trouble predicted', 'Sees the drop coming and gets ready.'], technical: ['AT_RISK', 'p ≥ 0.55: prefetch, compress, defer, warm worker.'] },
  { simple: ['Weak signal', 'Small photos, changes saved on the device.'], technical: ['DEGRADED', 'Cache-first, 240p media, writes via outbox.'] },
  { simple: ['No signal', 'Keeps working from saved copies.'], technical: ['OFFLINE', 'Cache-only, local compute, outbox holds writes.'] },
  { simple: ['Back online', 'Sends everything that waited.'], technical: ['Recovery', 'Outbox replay, deferred calls flushed, HD restored.'] },
];

function journeyIndex(s: AppState) {
  const hadTrouble = s.metrics.firstDegradedT != null;
  switch (s.netState) {
    case 'OFFLINE': return 3;
    case 'DEGRADED': return 2;
    case 'AT_RISK': return hadTrouble ? 4 : 1;
    default: return s.running && hadTrouble ? 4 : 0;
  }
}

export function Journey({ s }: { s: AppState }) {
  const now = journeyIndex(s);
  const reactive = s.mode === 'reactive';
  const color = { GOOD: 'var(--good)', AT_RISK: 'var(--risk)', DEGRADED: 'var(--bad)', OFFLINE: 'var(--off)' }[s.netState];
  return (
    <ol className="journey" aria-label="What the app is doing">
      {STEPS.map((step, i) => {
        const [title, text] = step[s.view];
        const skipped = reactive && i === 1;
        const cls = ['step', i < now && !skipped ? 'done' : '', i === now ? 'now' : '', skipped ? 'skipped' : ''].join(' ');
        return (
          <li key={title} className={cls} style={i === now ? { color } : undefined} aria-current={i === now ? 'step' : undefined}>
            <span className="step-mark" aria-hidden="true" />
            <h3>{title}</h3>
            <p>{skipped ? pick(s.view, 'Skipped: a normal app cannot see this coming.', 'Not available: reactive baseline has no predictor.') : text}</p>
          </li>
        );
      })}
    </ol>
  );
}

export function DemoControls({ s }: { s: AppState }) {
  const scenario = scenarioById(s.scenarioId);
  const progress = s.running ? Math.min(1, s.t / scenario.duration) : 0;
  const locked = s.bench.running;
  return (
    <div className="card">
      <div className="controls">
        <label className="field">
          <span>{pick(s.view, 'Situation', 'Scenario')}</span>
          <select className="select" value={s.scenarioId} disabled={s.running || locked} onChange={(e) => setScenario(e.target.value)}>
            {SCENARIOS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className="field" style={{ minWidth: 140 }}>
          <span>Speed</span>
          <select className="select" value={s.speed} disabled={s.running || locked} onChange={(e) => setSpeed(Number(e.target.value))}>
            <option value={1}>Real time</option>
            <option value={2}>2× faster</option>
            <option value={4}>4× faster</option>
          </select>
        </label>
        <div className="field">
          <span className="label">{pick(s.view, 'Run it as', 'Mode')}</span>
          <div className="seg lg" role="group" aria-label="Mode">
            <button type="button" aria-pressed={s.mode === 'predictive'} disabled={locked} onClick={() => setMode('predictive')}>
              {pick(s.view, 'With WebPulse', 'Predictive')}
            </button>
            <button type="button" aria-pressed={s.mode === 'reactive'} disabled={locked} onClick={() => setMode('reactive')}>
              {pick(s.view, 'Normal app', 'Reactive baseline')}
            </button>
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.autoActions} disabled={locked} onChange={(e) => setAutoActions(e.target.checked)} />
          {pick(s.view, 'Simulate a person using the app', 'Scripted user actions')}
        </label>
        <div className="grow">
          {s.running ? (
            <button type="button" className="btn" onClick={stopRun}>Stop</button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={locked} onClick={() => void startRun()}>
              {pick(s.view, 'Start', 'Start scenario')} <span className="arrow" aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </div>
      <p className="caption" style={{ marginTop: 'var(--s3)' }}>{scenario.description}</p>
      <div className="progress">
        <div className="track" aria-hidden="true"><div style={{ transform: `scaleX(${progress})` }} /></div>
        <span className="small mute num" style={{ minWidth: 110, textAlign: 'right' }}>
          {s.running ? `${Math.floor(s.t)}s of ${scenario.duration}s` : pick(s.view, 'Your real network', 'Live network')}
        </span>
      </div>
    </div>
  );
}

function bannerText(s: AppState) {
  const p = s.prediction;
  const H = p?.horizon ?? 15;
  const eta = p?.eta != null && p.eta > 0 && p.eta <= H ? `in about ${Math.max(1, Math.round(p.eta))} seconds` : `within ${H} seconds`;
  const simple = s.view === 'simple';
  if (s.mode === 'predictive') {
    switch (s.netState) {
      case 'GOOD':
        if (p && p.p > 0.3) return simple
          ? { text: 'All good for now, but the signal is slipping.', sub: 'Watching closely.' }
          : { text: 'Stable, risk rising', sub: `RTT trend ${p.trend >= 0 ? '+' : ''}${Math.round(p.trend)} ms/s` };
        return simple
          ? { text: `All good. No trouble expected in the next ${H} seconds.`, sub: 'Checking the connection every second.' }
          : { text: `Stable: no degradation forecast within ${H}s`, sub: 'Probing RTT, throughput, jitter and loss at 1 Hz' };
      case 'AT_RISK':
        return simple
          ? { text: `Trouble expected ${eta}. Getting ready now.`, sub: 'Saving what you will need, shrinking uploads, holding back extras.' }
          : { text: `Degradation likely ${eta.replace('in about', 'in ~').replace(' seconds', 's')} (p = ${(p?.p ?? 0).toFixed(2)})`, sub: 'Prefetching, compressing, deferring background calls' };
      case 'DEGRADED':
        return simple
          ? { text: 'Weak signal. The app switched to light mode.', sub: `${s.outboxCount} change(s) waiting safely on this device.` }
          : { text: 'Degraded: low-bandwidth policy active', sub: `Outbox: ${s.outboxCount} pending` };
      case 'OFFLINE':
        return simple
          ? { text: 'No signal, and the app still works.', sub: 'Using saved copies. Your changes send when signal returns.' }
          : { text: 'Offline: serving from cache', sub: `Outbox: ${s.outboxCount} pending · 0 lost` };
    }
  }
  switch (s.netState) {
    case 'DEGRADED':
      return simple
        ? { text: 'Things got slow, and the app is only reacting now.', sub: 'Nothing was saved in advance.' }
        : { text: 'Degraded: reacting after the fact', sub: 'No prefetch happened' };
    case 'OFFLINE':
      return simple
        ? { text: 'No signal, and things are failing.', sub: `${s.metrics.actionsFailed} of your actions failed so far.` }
        : { text: 'Offline: requests failing', sub: `${s.metrics.actionsFailed} failed user actions` };
    default:
      return simple
        ? { text: 'This is a normal app. It cannot see trouble coming.', sub: 'It only reacts once things are already slow or broken.' }
        : { text: 'Reactive baseline: prediction disabled', sub: 'Adapts only after observed degradation' };
  }
}

export function Banner({ s }: { s: AppState }) {
  const b = bannerText(s);
  return (
    <div className={`banner st-${s.netState}`} role="status">
      <span className="pill" style={{ borderColor: 'currentColor', background: 'transparent' }}><span className="dot" />{stateWord(s)}</span>
      <span className="banner-text" key={b.text}>{b.text}</span>
      <span className="banner-sub" key={b.sub}>{b.sub}</span>
    </div>
  );
}
