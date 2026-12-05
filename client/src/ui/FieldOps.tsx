import { useState, type FormEvent } from 'react';
import { analyze, closeDetail, loadMore, openReport, submitReport, type AppState } from '../pulse/engine';

const QUALITY_LABEL = { hd: 'HD', md: '480p', ld: '240p' } as const;

export function FieldOps({ s }: { s: AppState }) {
  const [title, setTitle] = useState('');
  const [severity, setSeverity] = useState('Medium');
  const [notes, setNotes] = useState('');

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitReport({ title: title.trim() || 'Untitled field report', severity, notes });
    setTitle('');
    setNotes('');
  };

  const d = s.detail;
  const a = s.analysis;

  return (
    <section id="app" className="card">
      <div className="card-head">
        <h2>FieldOps: the demo app running on WebPulse</h2>
        <span className="small muted">Open a report, submit one, or load more while the network is failing</span>
      </div>
      <div className="row">
        <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {s.feedError && <div className="empty">{s.feedError}</div>}
          <div className="feed">
            {s.feed.map((f) => (
              <button key={f.report.id} type="button" className="feed-card" onClick={() => void openReport(f.report.id)}>
                <div className="feed-img" style={f.img.status === 'failed' ? { background: '#FEE2E2', color: '#B91C1C' } : undefined}>
                  {f.img.status === 'ok' && f.img.url ? (
                    <>
                      <img src={f.img.url} alt="" />
                      <span className="badge img-badge">{QUALITY_LABEL[f.img.quality!]}{f.img.source === 'cache' ? ' · cache' : ''}</span>
                    </>
                  ) : f.img.status === 'failed' ? 'Image failed to load' : 'Loading…'}
                </div>
                <div className="feed-body">
                  <span className="feed-title">{f.report.title}</span>
                  <span className="feed-meta">
                    <span className={`sev-${f.report.severity}`}>{f.report.severity}</span>
                    <span>{f.report.author}</span>
                  </span>
                </div>
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <button type="button" className="btn" disabled={!s.hasMore} onClick={() => void loadMore()}>Load more reports</button>
            <span className="xs muted">{s.feed.length} reports loaded</span>
          </div>
          {d && (
            <div className="detail" aria-live="polite">
              <div className="card-head" style={{ marginBottom: 6 }}>
                <h3>{d.report?.title ?? 'Report'}</h3>
                <button type="button" className="btn" style={{ minHeight: 36 }} onClick={closeDetail}>Close</button>
              </div>
              {d.status === 'loading' && <p className="small muted" style={{ margin: 0 }}>Loading report…</p>}
              {d.status === 'failed' && <p className="small" style={{ margin: 0, color: '#B91C1C' }}>Could not load this report: the network request failed and nothing was cached.</p>}
              {d.status === 'ok' && d.report && (
                <p className="small" style={{ margin: 0 }}>
                  <span className={`sev-${d.report.severity}`}>{d.report.severity}</span> · {d.report.author} · {d.report.notes} ·{' '}
                  {d.report.sensorLog?.length ?? 0} sensor readings · <span className="badge">from {d.source}</span>
                </p>
              )}
            </div>
          )}
        </div>

        <div className="side">
          <form className="form" onSubmit={onSubmit}>
            <h3>New field report</h3>
            <label htmlFor="r-title">Title</label>
            <input id="r-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Pipe burst near gate 2" />
            <label htmlFor="r-sev">Severity</label>
            <select id="r-sev" className="select" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option>High</option><option>Medium</option><option>Low</option>
            </select>
            <label htmlFor="r-notes">Notes</label>
            <textarea id="r-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did you find?" />
            <p className="xs muted" style={{ margin: 0 }}>A 1,800-reading sensor log (about 20 KB) is attached automatically.</p>
            <button type="submit" className="btn btn-primary">Submit report</button>
            {s.localReports.length > 0 && (
              <ul className="status-list" aria-label="Your reports">
                {s.localReports.slice(0, 6).map((r) => (
                  <li key={r.clientId}><span>{r.title}</span><span className={`mono st-${r.status}`}>{r.status}</span></li>
                ))}
              </ul>
            )}
            <div className="mono small">Outbox: {s.outboxCount} pending</div>
          </form>

          <div className="form">
            <h3>Analyze reports</h3>
            <p className="xs muted" style={{ margin: 0 }}>
              Hotspot clustering and sensor anomaly detection. Runs on: <strong>{s.policy.compute === 'local' ? 'this device (Web Worker)' : 'the server'}</strong>
            </p>
            <button type="button" className="btn" disabled={s.analysisStatus === 'running'} onClick={() => void analyze()}>
              {s.analysisStatus === 'running' ? 'Analyzing…' : 'Run analysis'}
            </button>
            {s.analysisStatus === 'failed' && <p className="small" style={{ margin: 0, color: '#B91C1C' }}>Analysis failed: server unreachable.</p>}
            {a && s.analysisStatus !== 'failed' && (
              <p className="small" style={{ margin: 0 }}>
                {a.total} reports · High {a.counts.High ?? 0} · Medium {a.counts.Medium ?? 0} · Low {a.counts.Low ?? 0} · {a.anomalies} sensor anomalies ·
                top hotspot {a.hotspots[0] ? `${a.hotspots[0].lat}, ${a.hotspots[0].lng} (${a.hotspots[0].reports})` : 'n/a'} ·{' '}
                <span className="badge">{a.location === 'device' ? 'Web Worker' : 'server'} · {a.computeMs} ms</span>
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
