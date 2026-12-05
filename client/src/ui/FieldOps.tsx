import { useState, type FormEvent } from 'react';
import { analyze, closeDetail, loadMore, openReport, submitReport, type AppState } from '../pulse/engine';
import { pick, Term } from './Term';

const QUALITY = { hd: 'HD', md: 'Medium', ld: 'Small' } as const;
const STATUS = {
  simple: { sending: 'Sending…', queued: 'Saved, will send', synced: 'Sent', failed: 'Failed' },
  technical: { sending: 'sending', queued: 'queued', synced: 'synced', failed: 'failed' },
} as const;
const STATUS_COLOR = { sending: 'var(--mute)', queued: 'var(--risk)', synced: 'var(--good)', failed: 'var(--bad)' } as const;

export function FieldOps({ s }: { s: AppState }) {
  const [title, setTitle] = useState('');
  const [severity, setSeverity] = useState('Medium');
  const [notes, setNotes] = useState('');
  const v = s.view;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitReport({ title: title.trim() || 'Untitled field report', severity, notes });
    setTitle('');
    setNotes('');
  };

  const d = s.detail;
  const a = s.analysis;

  return (
    <section className="section" id="app" aria-labelledby="app-title">
      <div className="container">
        <div className="section-head">
          <div>
            <h2 id="app-title">{pick(v, 'Try it yourself', 'FieldOps demo app')}</h2>
            <p>
              {pick(v,
                'A small app for field workers, running on WebPulse. Open a report, send one, or load more while the signal is dropping, and see what still works.',
                'A field-reporting client built on the engine: feed with adaptive media, outbox-backed writes and a compute router.')}
            </p>
          </div>
        </div>
        <div className="split">
          <div className="main stack">
            {s.feedError && <div className="empty">{s.feedError}</div>}
            <div className="feed">
              {s.feed.map((f) => (
                <button key={f.report.id} type="button" className="feed-card" onClick={() => void openReport(f.report.id)} aria-label={`Open report: ${f.report.title}`}>
                  <div className="feed-surface">
                    <div className={`feed-img ${f.img.status === 'failed' ? 'failed' : ''}`}>
                      {f.img.status === 'ok' && f.img.url ? (
                        <>
                          <img src={f.img.url} alt="" />
                          <span className="img-tag">{QUALITY[f.img.quality!]}{f.img.source === 'cache' ? pick(v, ' · saved', ' · cache') : ''}</span>
                        </>
                      ) : f.img.status === 'failed' ? pick(v, 'Photo could not load', 'Image failed') : <span className="loading" aria-label="Loading photo" />}
                    </div>
                    <div className="feed-body">
                      <span className="feed-title">{f.report.title}</span>
                      <span className="feed-meta">
                        <span className={`sev-${f.report.severity}`}>{f.report.severity}</span>
                        <span>{f.report.author}</span>
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s3)', alignItems: 'center' }}>
              <button type="button" className="btn" disabled={!s.hasMore} onClick={() => void loadMore()}>{pick(v, 'Load more reports', 'Load next page')}</button>
              <span className="caption num">{s.feed.length} {pick(v, 'reports showing', 'reports loaded')}</span>
            </div>
            {d && (
              <div className="detail" aria-live="polite">
                <div className="card-head" style={{ marginBottom: 'var(--s2)' }}>
                  <h3 className="card-title">{d.report?.title ?? pick(v, 'Report', 'Report')}</h3>
                  <button type="button" className="btn btn-sm" onClick={closeDetail}>Close report</button>
                </div>
                {d.status === 'loading' && <p className="small mute">{pick(v, 'Opening the report…', 'Fetching report…')}</p>}
                {d.status === 'failed' && (
                  <p className="small" style={{ color: 'var(--bad)' }}>
                    {pick(v, 'This report could not open: there is no signal and it was not saved in advance.', 'Request failed and the report was not in the cache.')}
                  </p>
                )}
                {d.status === 'ok' && d.report && (
                  <p className="small" style={{ color: 'var(--body)' }}>
                    <span className={`sev-${d.report.severity}`}>{d.report.severity}</span> · {d.report.author} · {d.report.notes}{' '}
                    · <span className="num">{d.report.sensorLog?.length ?? 0}</span> {pick(v, 'sensor readings', 'sensor samples')} ·{' '}
                    <span className={`tag ${d.source === 'cache' ? 'st-AT_RISK' : 'st-GOOD'}`}>
                      {d.source === 'cache' ? pick(v, 'from saved copy', 'cache') : pick(v, 'from the server', 'network')}
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="aside">
            <form className="panel" onSubmit={onSubmit} noValidate>
              <h3>{pick(v, 'Send a field report', 'New field report')}</h3>
              <label className="field">
                <span>Title</span>
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Pipe burst near gate 2" />
              </label>
              <label className="field">
                <span>Severity</span>
                <select className="select" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                  <option>High</option><option>Medium</option><option>Low</option>
                </select>
              </label>
              <label className="field">
                <span>Notes</span>
                <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did you find?" />
              </label>
              <p className="caption">
                {pick(v, 'A sensor log (about 20 KB) is attached automatically, like a real device would.', 'Attaches an 1,800-sample sensor log (~20 KB JSON).')}
              </p>
              <button type="submit" className="btn btn-primary">Send report</button>
              {s.localReports.length > 0 && (
                <ul className="mine" aria-label={pick(v, 'Reports you sent', 'Local reports')}>
                  {s.localReports.slice(0, 6).map((r) => (
                    <li key={r.clientId}>
                      <span>{r.title}</span>
                      <span style={{ color: STATUS_COLOR[r.status], fontWeight: 500, whiteSpace: 'nowrap' }}>{STATUS[v][r.status]}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="small num">
                <Term tip="Changes stored on this device (IndexedDB) and sent automatically when the signal allows. They survive a page reload.">
                  {pick(v, 'Waiting to send', 'Outbox')}
                </Term>: {s.outboxCount}
              </p>
            </form>

            <div className="panel">
              <h3>{pick(v, 'Find problem hotspots', 'Analyze reports')}</h3>
              <p className="small" style={{ color: 'var(--body)' }}>
                {pick(v, 'Groups reports by location and spots unusual sensor readings. Runs on ', 'k-means hotspot clustering and 3σ sensor anomaly detection. Location: ')}
                <strong>{s.policy.compute === 'local' ? pick(v, 'this device', 'Web Worker') : pick(v, 'the server', 'server')}</strong>.
              </p>
              <button type="button" className="btn" disabled={s.analysisStatus === 'running'} onClick={() => void analyze()}>
                {s.analysisStatus === 'running' ? pick(v, 'Analysing…', 'Running…') : pick(v, 'Find hotspots', 'Run analysis')}
              </button>
              {s.analysisStatus === 'failed' && (
                <p className="small" style={{ color: 'var(--bad)' }}>{pick(v, 'Could not run: the server is unreachable and a normal app has no plan B.', 'Failed: server unreachable, no local fallback in baseline.')}</p>
              )}
              {a && s.analysisStatus !== 'failed' && (
                <p className="small num" style={{ color: 'var(--body)' }}>
                  {a.total} reports · {a.counts.High ?? 0} high · {a.anomalies} {pick(v, 'unusual readings', 'anomalies')} ·{' '}
                  {pick(v, 'busiest area', 'top hotspot')} {a.hotspots[0] ? `${a.hotspots[0].lat}, ${a.hotspots[0].lng}` : 'n/a'} ·{' '}
                  <span className="tag st-GOOD">{a.location === 'device' ? pick(v, 'done on this device', 'Web Worker') : pick(v, 'done on the server', 'server')} · {a.computeMs} ms</span>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
