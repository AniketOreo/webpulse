import { analyzeReports } from '../shared/analyze.js';

self.onmessage = (e: MessageEvent<{ id: number; reports: Parameters<typeof analyzeReports>[0] }>) => {
  const result = analyzeReports(e.data.reports);
  self.postMessage({ id: e.data.id, result: { ...result, location: 'device' } });
};
