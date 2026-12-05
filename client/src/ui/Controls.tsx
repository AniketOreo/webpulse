import { SCENARIOS, scenarioById } from '../pulse/scenarios';
import { setAutoActions, setMode, setScenario, setSpeed, startRun, stopRun, type AppState } from '../pulse/engine';
import { STATE_STYLE } from './theme';

export function Header({ s }: { s: AppState }) {
  const st = STATE_STYLE[s.netState];
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">
          <svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1D4ED8" />
            <polyline points="4,17 10,17 13,9 18,24 21,14 28,14" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <div className="brand-name">WebPulse</div>
            <div className="brand-sub">Predictive network-aware application</div>
          </div>
        </div>
        <nav className="nav" aria-label="Sections">
          <a href="#monitor">Live monitor</a>
          <a href="#policy">Adaptations</a>
          <a href="#app">FieldOps app</a>
          <a href="#bench">Benchmark</a>
        </nav>
        <div className="pill" style={{ background: st.bg, color: st.fg }} aria-live="polite">
          <span className="dot" style={{ background: st.fg }} />
          {st.label}
        </div>
      </div>
    </header>
  );
}

export function Simulator({ s }: { s: AppState }) {
  const scenario = scenarioById(s.scenarioId);
  const pct = s.running ? Math.min(100, (s.t / scenario.duration) * 100) : 0;
  const locked = s.bench.running;
  return (
    <section className="card sim" aria-label="Network simulator">
      <div className="sim-title">
        <h2>Network simulator</h2>
        <p>{scenario.description}</p>
      </div>
      <label className="field">
        Scenario
        <select className="select" value={s.scenarioId} disabled={s.running || locked} onChange={(e) => setScenario(e.target.value)}>
          {SCENARIOS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label className="field">
        Speed
        <select className="select" value={s.speed} disabled={s.running || locked} onChange={(e) => setSpeed(Number(e.target.value))}>
          <option value={1}>1× real time</option>
          <option value={2}>2× faster</option>
          <option value={4}>4× faster</option>
        </select>
      </label>
      <div role="group" aria-label="Mode" className="seg">
        <button type="button" aria-pressed={s.mode === 'predictive'} disabled={locked} onClick={() => setMode('predictive')}>Predictive (WebPulse on)</button>
        <button type="button" className="react" aria-pressed={s.mode === 'reactive'} disabled={locked} onClick={() => setMode('reactive')}>Reactive (baseline)</button>
      </div>
      <label className="check">
        <input type="checkbox" checked={s.autoActions} disabled={locked} onChange={(e) => setAutoActions(e.target.checked)} />
        Scripted user actions
      </label>
      {s.running ? (
        <button type="button" className="btn" onClick={stopRun}>Stop</button>
      ) : (
        <button type="button" className="btn btn-primary" disabled={locked} onClick={() => void startRun()}>Start scenario</button>
      )}
      <div className="progress">
        <div className="track" aria-hidden="true"><div style={{ width: `${pct}%` }} /></div>
        <span className="mono small" style={{ minWidth: 92 }}>
          {s.running ? `t = ${Math.floor(s.t)}s / ${scenario.duration}s` : 'live network'}
        </span>
      </div>
    </section>
  );
}

function bannerText(s: AppState) {
  const p = s.prediction;
  if (s.mode === 'predictive') {
    switch (s.netState) {
      case 'GOOD':
        return p && p.p > 0.3
          ? { text: 'Connection stable for now', sub: `Risk rising: RTT trend ${p.trend >= 0 ? '+' : ''}${Math.round(p.trend)} ms/s` }
          : { text: `Connection stable: no degradation expected in the next ${p?.horizon ?? 15}s`, sub: 'Probing RTT, throughput, jitter and loss every second' };
      case 'AT_RISK': {
        const eta = p?.eta != null && p.eta > 0 && p.eta <= (p?.horizon ?? 15) ? `in ~${Math.max(1, Math.round(p.eta))}s` : `within ${p?.horizon ?? 15}s`;
        return { text: `Degradation likely ${eta} (p = ${(p?.p ?? 0).toFixed(2)})`, sub: 'Preparing offline-first mode: prefetching, compressing, deferring' };
      }
      case 'DEGRADED':
        return { text: 'Network degraded: low-bandwidth mode', sub: `Writes go through the outbox · ${s.outboxCount} pending` };
      case 'OFFLINE':
        return { text: 'Offline: app running from cache', sub: `Outbox: ${s.outboxCount} pending · nothing lost` };
    }
  }
  switch (s.netState) {
    case 'DEGRADED':
      return { text: 'Requests slowing down: reacting now', sub: 'Nothing was prefetched, so content not yet loaded is at risk' };
    case 'OFFLINE':
      return { text: 'Offline: requests failing', sub: `${s.metrics.actionsFailed} user action(s) failed so far` };
    default:
      return { text: 'Prediction disabled: reactive baseline', sub: 'The app only responds after requests slow down or fail' };
  }
}

export function Banner({ s }: { s: AppState }) {
  const st = STATE_STYLE[s.netState];
  const b = bannerText(s);
  return (
    <div className="banner" role="status" style={{ background: st.bg, color: st.fg, borderColor: st.border }}>
      <span className="banner-tag" style={{ background: st.fg }}>{st.label}</span>
      <span className="banner-text">{b.text}</span>
      <span className="banner-sub">{b.sub}</span>
    </div>
  );
}
