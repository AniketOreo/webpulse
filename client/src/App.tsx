import { useEffect } from 'react';
import { init, store } from './pulse/engine';
import { useStore } from './pulse/store';
import { Banner, Header, Simulator } from './ui/Controls';
import { ImpactCard, LogCard, MonitorCard, PolicyCard, PredictionCard } from './ui/Monitor';
import { FieldOps } from './ui/FieldOps';
import { Benchmark } from './ui/Benchmark';

export default function App() {
  const s = useStore(store);
  useEffect(() => init(), []);

  return (
    <>
      <Header s={s} />
      <main>
        <Simulator s={s} />
        <Banner s={s} />
        <div className="row">
          <MonitorCard s={s} />
          <div className="side">
            <PredictionCard s={s} />
            <ImpactCard s={s} />
          </div>
        </div>
        <div className="row">
          <PolicyCard s={s} />
          <LogCard s={s} />
        </div>
        <FieldOps s={s} />
        <Benchmark s={s} />
        <footer>
          <span>WebPulse · SpectoV National Hackathon submission</span>
          <span>React · Service Worker · IndexedDB · Web Workers · CompressionStream</span>
        </footer>
      </main>
    </>
  );
}
