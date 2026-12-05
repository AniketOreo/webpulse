import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderPhoto, SIZES } from './png.js';
import {
  listReports, getReport, addReport, allReports, changedSince, currentVersion, stats, startBackgroundAgents,
} from './data.js';
import { analyzeReports } from '../client/src/shared/analyze.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');
const PORT = process.env.PORT || 3001;

const app = express();
app.disable('x-powered-by');

// body-parser inflates gzip request bodies on its own (Content-Encoding: gzip).
app.use('/api', express.json({ limit: '5mb' }));
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/api/ping', (_req, res) => res.json({ t: Date.now() }));

// Throughput probe: a payload of the requested size that cannot be compressed.
app.get('/api/probe', (req, res) => {
  const kb = Math.min(256, Math.max(1, Number(req.query.kb) || 24));
  res.type('application/octet-stream').send(crypto.randomBytes(kb * 1024));
});

app.get('/api/reports', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const size = Math.min(24, Math.max(1, Number(req.query.size) || 6));
  res.json(listReports(page, size));
});

app.get('/api/reports/:id', (req, res) => {
  const r = getReport(req.params.id);
  if (!r) return res.status(404).json({ error: 'not found' });
  res.json(r);
});

app.post('/api/reports', (req, res) => {
  const wireBytes = Number(req.headers['content-length']) || 0;
  const rawBytes = Buffer.byteLength(JSON.stringify(req.body || {}));
  const r = addReport(req.body || {}, 'You');
  res.status(201).json({ ok: true, id: r.id, version: currentVersion(), wireBytes, rawBytes, compressed: req.headers['content-encoding'] === 'gzip' });
});

app.get('/api/sync', (req, res) => {
  const since = Number(req.query.since) || 0;
  res.json({ version: currentVersion(), changed: changedSince(since), stats: stats() });
});

app.post('/api/compute', (req, res) => {
  const result = analyzeReports(allReports());
  res.json({ ...result, location: 'server' });
});

app.post('/api/telemetry', (_req, res) => res.status(204).end());

const mediaCache = new Map();
app.get('/api/media/:id', (req, res) => {
  const id = Math.max(1, Math.min(18, Number(req.params.id) || 1));
  const q = SIZES[req.query.q] ? req.query.q : 'md';
  const key = `${id}-${q}`;
  if (!mediaCache.has(key)) mediaCache.set(key, renderPhoto(id, q));
  res.set('Cache-Control', 'public, max-age=86400');
  res.type('image/png').send(mediaCache.get(key));
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'unknown endpoint' }));

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, {
    setHeaders(res, file) {
      if (file.endsWith('sw.js') || file.endsWith('.html') || file.endsWith('asset-manifest.json')) res.set('Cache-Control', 'no-cache');
    },
  }));
  app.get('*', (_req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

// Render every photo up front so drawing one never blocks a latency probe.
const t0 = Date.now();
for (let id = 1; id <= 18; id++) for (const q of Object.keys(SIZES)) mediaCache.set(`${id}-${q}`, renderPhoto(id, q));
console.log(`Rendered ${mediaCache.size} photos in ${Date.now() - t0} ms`);

startBackgroundAgents();
app.listen(PORT, () => console.log(`WebPulse server listening on http://localhost:${PORT}`));
