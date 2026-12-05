// Report analysis shared by the server (/api/compute) and the browser Web Worker.
// The same code runs in either place, so the app can move the work to wherever it is cheaper.

const STOP = new Set(['the', 'a', 'an', 'of', 'at', 'on', 'in', 'near', 'and', 'to', 'for', 'with', 'is', 'by', '-', '·']);

function kmeans(points, k, iterations, seed) {
  let s = seed;
  const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  let centers = Array.from({ length: k }, () => points[Math.floor(rand() * points.length)]);
  let assign = new Array(points.length).fill(0);
  for (let it = 0; it < iterations; it++) {
    assign = points.map((p) => {
      let best = 0;
      let bestD = Infinity;
      centers.forEach((c, i) => {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      });
      return best;
    });
    centers = centers.map((c, i) => {
      const members = points.filter((_, j) => assign[j] === i);
      if (!members.length) return c;
      return [members.reduce((a, p) => a + p[0], 0) / members.length, members.reduce((a, p) => a + p[1], 0) / members.length];
    });
  }
  const cost = points.reduce((a, p, j) => a + (p[0] - centers[assign[j]][0]) ** 2 + (p[1] - centers[assign[j]][1]) ** 2, 0);
  return { centers, assign, cost };
}

export function analyzeReports(reports) {
  const started = Date.now();
  const counts = { High: 0, Medium: 0, Low: 0 };
  const words = new Map();
  for (const r of reports) {
    counts[r.severity] = (counts[r.severity] || 0) + 1;
    for (const w of `${r.title} ${r.notes || ''}`.toLowerCase().split(/[^a-z0-9]+/)) {
      if (w.length > 2 && !STOP.has(w)) words.set(w, (words.get(w) || 0) + 1);
    }
  }
  const keywords = [...words.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([word, count]) => ({ word, count }));

  // Hotspot clustering: many k-means restarts so the work is noticeable.
  const points = reports.map((r) => [r.lat, r.lng]);
  let best = null;
  if (points.length >= 3) {
    for (let restart = 0; restart < 120; restart++) {
      const res = kmeans(points, 3, 40, restart + 7);
      if (!best || res.cost < best.cost) best = res;
    }
  }
  const hotspots = best
    ? best.centers.map((c, i) => ({ lat: +c[0].toFixed(4), lng: +c[1].toFixed(4), reports: best.assign.filter((a) => a === i).length }))
      .sort((a, b) => b.reports - a.reports)
    : [];

  // Sensor anomalies: readings more than 3 standard deviations from the mean.
  let anomalies = 0;
  for (const r of reports) {
    const log = r.sensorLog;
    if (!log || !log.length) continue;
    const mean = log.reduce((a, b) => a + b, 0) / log.length;
    const sd = Math.sqrt(log.reduce((a, b) => a + (b - mean) ** 2, 0) / log.length) || 1;
    anomalies += log.filter((v) => Math.abs(v - mean) / sd > 3).length;
  }

  return { total: reports.length, counts, keywords, hotspots, anomalies, computeMs: Date.now() - started };
}
