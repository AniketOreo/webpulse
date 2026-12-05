import { useEffect, useRef, useState } from 'react';
import { store, type AppState } from '../pulse/engine';
import type { HoverTarget } from '../scene/mountScene';
import { pick } from './Term';

const LINK_WORDS = {
  simple: { GOOD: 'Connection good', AT_RISK: 'Getting weaker', DEGRADED: 'Weak', OFFLINE: 'Lost' },
  technical: { GOOD: 'GOOD', AT_RISK: 'AT_RISK', DEGRADED: 'DEGRADED', OFFLINE: 'OFFLINE' },
} as const;

export function HeroScene({ s }: { s: AppState }) {
  const box = useRef<HTMLDivElement>(null);
  const device = useRef<HTMLSpanElement>(null);
  const server = useRef<HTMLSpanElement>(null);
  const link = useRef<HTMLSpanElement>(null);
  const [hover, setHover] = useState<HoverTarget>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    import('../scene/mountScene')
      .then(({ mountScene }) => {
        if (cancelled || !box.current || !device.current || !server.current || !link.current) return;
        try {
          cleanup = mountScene(box.current, {
            getInput: () => {
              const st = store.get();
              return { state: st.netState, outbox: st.outboxCount, predictive: st.mode === 'predictive' };
            },
            labels: { device: device.current, server: server.current, link: link.current },
            onHover: setHover,
            onClick: (t) => document.getElementById(t === 'device' ? 'app' : 'demo')?.scrollIntoView({ block: 'start' }),
          });
        } catch {
          setFailed(true);
        }
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  const card = hover === 'device'
    ? {
      title: pick(s.view, 'Your device', 'Client'),
      text: pick(s.view,
        'When trouble is coming, WebPulse wraps it in a shell of saved data, and changes you make stack up safely beside it. Click to try the app.',
        'Shell = prefetched cache. Stacked blocks = outbox items in IndexedDB. Click to open the FieldOps demo.'),
    }
    : hover === 'server'
      ? {
        title: pick(s.view, 'The server', 'Origin server'),
        text: pick(s.view,
          'Each dot is a piece of data travelling to it. Fewer, slower dots mean a weaker signal. Click to see the live readings.',
          'Packet speed and density follow the policy state. Click to jump to the live monitor.'),
      }
      : null;

  return (
    <div
      className="scene"
      ref={box}
      role="img"
      aria-label={`Illustration: data travelling between your device and the server. Connection: ${LINK_WORDS.simple[s.netState].toLowerCase()}.`}
    >
      {failed && <div className="scene-fallback">The 3D view needs WebGL, which this browser has turned off. Everything else works.</div>}
      <span className={`scene-label ${hover === 'device' ? 'on' : ''}`} ref={device}>{pick(s.view, 'Your device', 'Client')}</span>
      <span className={`scene-label ${hover === 'server' ? 'on' : ''}`} ref={server}>{pick(s.view, 'Server', 'Origin')}</span>
      <span className={`scene-label link st-${s.netState}`} ref={link}>{LINK_WORDS[s.view][s.netState]}</span>
      {!failed && <span className="scene-hint">{pick(s.view, 'Hover the device or server', 'Hover nodes for details')}</span>}
      <div className={`scene-card ${card ? 'on' : ''}`} aria-hidden={!card}>
        {card && (<><strong>{card.title}</strong>{card.text}</>)}
      </div>
    </div>
  );
}
