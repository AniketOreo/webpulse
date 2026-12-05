import type { Conditions } from './types';

export interface Scenario {
  id: string;
  name: string;
  description: string;
  duration: number; // seconds
  at(t: number): Conditions;
}

const good = (rtt = 50, kbps = 20000): Conditions => ({ rtt, kbps, loss: 0, offline: false });

export const SCENARIOS: Scenario[] = [
  {
    id: 'tunnel',
    name: 'Entering a tunnel',
    description: 'Latency climbs for 20s, then a 15s outage, then recovery.',
    duration: 60,
    at(t) {
      if (t < 10) return good();
      if (t < 30) {
        const k = (t - 10) / 20;
        return { rtt: 50 + k * k * 1750, kbps: 20000 * Math.pow(1 - k, 1.6) + 150, loss: k > 0.6 ? (k - 0.6) * 0.5 : 0, offline: false };
      }
      if (t < 45) return { rtt: 0, kbps: 0, loss: 1, offline: true };
      if (t < 48) return good(250, 3000);
      return good(60, 18000);
    },
  },
  {
    id: 'handover',
    name: 'Network handover (4G to 2G)',
    description: 'Bandwidth steps down from 4G to 3G to 2G over 40s, no full outage.',
    duration: 60,
    at(t) {
      if (t < 8) return good(60, 15000);
      if (t < 48) {
        const k = (t - 8) / 40;
        return { rtt: 60 + k * 1300, kbps: Math.max(120, 15000 * Math.pow(1 - k, 2.2)), loss: k > 0.7 ? 0.08 : 0, offline: false };
      }
      return { rtt: 1400, kbps: 120, loss: 0.1, offline: false };
    },
  },
  {
    id: 'flaky',
    name: 'Flaky café Wi-Fi',
    description: 'High jitter and packet loss with two short drop-outs.',
    duration: 60,
    at(t) {
      if ((t >= 22 && t < 27) || (t >= 44 && t < 48)) return { rtt: 0, kbps: 0, loss: 1, offline: true };
      const wobble = 300 + 260 * Math.sin(t * 1.3) + 180 * Math.sin(t * 0.37);
      return { rtt: Math.max(60, wobble), kbps: 2500 + 1500 * Math.sin(t * 0.8), loss: t > 15 ? 0.2 : 0.08, offline: false };
    },
  },
];

export const scenarioById = (id: string) => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
