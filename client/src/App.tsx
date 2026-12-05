import { useEffect } from 'react';
import { init, store } from './pulse/engine';
import { useStore } from './pulse/store';
import { Banner, DemoControls, Hero, Journey, Nav } from './ui/Controls';
import { LogCard, MonitorCard, PolicyCard, PredictionCard, RunSummary } from './ui/Monitor';
import { FieldOps } from './ui/FieldOps';
import { Benchmark } from './ui/Benchmark';
import { pick } from './ui/Term';

export default function App() {
  const s = useStore(store);
  useEffect(() => init(), []);
  const v = s.view;

  return (
    <>
      <a className="skip" href="#demo">Skip to the live demo</a>
      <Nav s={s} />
      <main>
        <Hero s={s} />

        <section className="section" id="demo" aria-labelledby="demo-title">
          <div className="container stack">
            <div className="section-head">
              <div>
                <h2 id="demo-title">{pick(v, 'Live demo', 'Live monitor and simulator')}</h2>
                <p>
                  {pick(v,
                    'Pick a situation, like driving into a tunnel, and press Start. The signal gets worse on purpose so you can watch the app react, or get ready early.',
                    'Scripted network scenarios are injected into every request (latency, bandwidth, loss, outages). Real probes still run against the server.')}
                </p>
              </div>
            </div>
            <DemoControls s={s} />
            <Banner s={s} />
            <div className="card">
              <Journey s={s} />
            </div>
            <div className="split top">
              <MonitorCard s={s} />
              <div className="aside stack">
                <PredictionCard s={s} />
                <RunSummary s={s} />
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="changes" aria-labelledby="changes-title">
          <div className="container stack">
            <div className="section-head">
              <div>
                <h2 id="changes-title">{pick(v, 'What the app changes', 'Adaptation policy')}</h2>
                <p>
                  {pick(v,
                    'Seven things the app adjusts on its own as the signal changes. Highlighted rows are different from normal right now.',
                    'Current policy per dimension, driven by the hysteresis state machine, plus the decision log.')}
                </p>
              </div>
            </div>
            <div className="split">
              <PolicyCard s={s} />
              <LogCard s={s} />
            </div>
          </div>
        </section>

        <FieldOps s={s} />
        <Benchmark s={s} />
      </main>
      <footer>
        <div className="container footer-inner">
          <span>WebPulse · SpectoV National Hackathon</span>
          <span>{pick(v, 'Works offline. Your changes are kept on this device until they are sent.', 'React · Service Worker · IndexedDB · Web Workers · CompressionStream · Three.js')}</span>
        </div>
      </footer>
    </>
  );
}
