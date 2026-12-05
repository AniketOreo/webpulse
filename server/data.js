// In-memory report store with a version counter for delta sync.
const TITLES = [
  'Valve leak at pump station', 'Road blocked by fallen tree', 'Substation inspection', 'Water main pressure drop',
  'Transformer overheating', 'Bridge expansion joint crack', 'Flooded underpass', 'Signal cabinet damaged',
  'Pipeline corrosion spotted', 'Streetlight cluster outage', 'Landslide debris on road', 'Cooling tower vibration',
  'Gas odour reported', 'Sewer overflow near market', 'Solar array panel damage', 'Rail crossing barrier stuck',
  'Telecom mast cable loose', 'Reservoir level sensor fault',
];
const AGENTS = ['A. Rao', 'S. Iyer', 'M. Khan', 'P. Das', 'R. Mehta', 'K. Nair'];
const SEVERITIES = ['High', 'Medium', 'Low'];
const NOTES = [
  'Crew requested, area cordoned off.', 'Readings unstable since morning.', 'Photo attached, needs supervisor review.',
  'Temporary fix applied, follow-up required.', 'Local residents notified.', 'Access road partially blocked.',
];

function sensorLog(seed, n = 1800) {
  let s = seed;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const noise = (s / 0x7fffffff - 0.5) * 4;
    out[i] = +(50 + 8 * Math.sin(i / 40) + noise + (i % 333 === 0 ? 25 : 0)).toFixed(2);
  }
  return out;
}

let version = 0;
const reports = [];

export function makeReport(i, extra = {}) {
  return {
    id: `r${i}`,
    title: TITLES[i % TITLES.length],
    severity: SEVERITIES[(i * 7) % 3],
    author: AGENTS[i % AGENTS.length],
    notes: NOTES[i % NOTES.length],
    lat: +(19.07 + ((i * 37) % 100) / 1000 + (i % 3) * 0.08).toFixed(4),
    lng: +(72.87 + ((i * 53) % 100) / 1000 + (i % 3) * 0.06).toFixed(4),
    imageId: (i % 18) + 1,
    createdAt: Date.now() - (40 - i) * 7 * 60 * 1000,
    sensorLog: sensorLog(i + 1),
    version: ++version,
    ...extra,
  };
}

for (let i = 0; i < 24; i++) reports.push(makeReport(i));

export const summary = ({ sensorLog: _omit, ...rest }) => ({ ...rest, sensorReadings: _omit ? _omit.length : 0 });

export function listReports(page, size) {
  const sorted = [...reports].sort((a, b) => b.createdAt - a.createdAt);
  const start = (page - 1) * size;
  return { page, items: sorted.slice(start, start + size).map(summary), hasMore: start + size < sorted.length, version };
}

export const getReport = (id) => reports.find((r) => r.id === id);
export const allReports = () => reports;
export const currentVersion = () => version;

export function addReport(input, author) {
  const i = reports.length;
  const r = makeReport(i, {
    id: input.clientId ? `c-${input.clientId}` : `r${i}`,
    title: String(input.title || 'Untitled report').slice(0, 120),
    severity: SEVERITIES.includes(input.severity) ? input.severity : 'Medium',
    notes: String(input.notes || '').slice(0, 500),
    author: author || 'You',
    createdAt: input.createdAt || Date.now(),
    sensorLog: Array.isArray(input.sensorLog) ? input.sensorLog.slice(0, 5000).map(Number) : [],
  });
  const existing = reports.findIndex((x) => x.id === r.id);
  if (existing >= 0) return reports[existing]; // idempotent replay from the client outbox
  reports.push(r);
  if (reports.length > 200) reports.splice(0, reports.length - 200);
  return r;
}

export function changedSince(since) {
  return reports.filter((r) => r.version > since).map(summary);
}

export function stats() {
  const high = reports.filter((r) => r.severity === 'High').length;
  return { total: reports.length, high, lastUpdate: Math.max(...reports.map((r) => r.createdAt)) };
}

// Other field agents keep filing reports, so adaptive sync has something to fetch.
export function startBackgroundAgents() {
  setInterval(() => {
    const i = reports.length;
    addReport({ title: TITLES[(i * 5) % TITLES.length], severity: SEVERITIES[i % 3], notes: NOTES[i % NOTES.length] }, AGENTS[i % AGENTS.length]);
  }, 20000).unref();
}
