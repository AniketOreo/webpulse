# WebPulse: a predictive, network-aware web application

**Live demo: https://webpulse-r09e.onrender.com** (free hosting: the first load after a quiet spell can take about a minute)

Most web apps react to the network: the connection gets slow, then the app gets slow.
**WebPulse predicts short-term connectivity problems and restructures how the app works before they happen.**

When it forecasts trouble ("degradation likely in ~7s"), it prefetches what the user will need,
defers non-critical requests, compresses uploads, lowers media quality, switches its caching strategy,
moves computation onto the device, and routes writes through an offline outbox. Then it measures the
difference against a conventional reactive app in the same scenario.

Built for the **SpectoV National Hackathon** problem statement *WebPulse: Predictive Network-Aware Application*.

## Results (tunnel scenario, same scripted user actions)

| Metric | Reactive baseline | WebPulse (predictive) |
|---|---|---|
| Failed user actions | 6 | **0** |
| Slowest 5% of actions (p95 wait) | 4.0 s | **0.8 s** |
| Data uploaded | 48 KB | **15 KB** |
| Warning before degradation | 0 s | **5 s** |
| Prediction precision | n/a | 100% |

These numbers come from the app's own benchmark, run against the live deployment at 2× speed. Press **Run benchmark** on the live site to reproduce them. Results vary a little between runs because the simulator adds random jitter and packet loss.

## What the app shows

- **Network monitor:** live round-trip time with a dashed 15-second forecast, throughput, probe loss and `effectiveType`.
- **Prediction:** probability of degradation in the next 15s, expected time until it happens, and the model's inputs.
- **Adaptation policy:** what each of the 7 adaptation dimensions is doing right now.
- **Adaptation log:** every decision the engine makes, with timestamps.
- **FieldOps demo app:** a field-reporting app (feed with photos, report form with a 20 KB sensor log, analysis) that runs on the engine.
- **Benchmark:** the same scenario run twice, reactive vs predictive, with the comparison charted.

## How it works

```
Monitor ──► Predictor ──► Policy engine ──► Adapters
(probes,     (Holt forecast  (state machine    ├ Cache controller (5 strategies)
 Network      + online        with hysteresis)  ├ Adaptive media (3 qualities)
 Info API)    logistic                          ├ Request scheduler (defers background calls)
              regression)                       ├ Compressor (gzip via CompressionStream)
                                                ├ Outbox (IndexedDB, replayed on recovery)
                                                ├ Adaptive sync (3s / 8s / 20s / paused)
                                                └ Compute router (server ⇄ Web Worker)
```

### 1. Network monitoring (`client/src/pulse/monitor.ts`)
- A latency probe (`/api/ping`) every second and a 24 KB throughput probe every 5 seconds.
- The browser's Network Information API (`effectiveType`, `downlink`, `rtt`) where it is available.
- Browser `online` and `offline` events.

### 2. Connectivity prediction (`client/src/pulse/predictor.ts`)
- **Holt's double exponential smoothing** tracks the RTT level and trend and forecasts RTT 15 seconds ahead.
- A **logistic model** combines the forecast, trend, jitter, probe loss, throughput drop and `effectiveType`
  drops into P(degradation within 15s). Degradation means RTT above 800 ms or a failed probe.
- **Online learning:** 15 seconds after each prediction the real outcome is known. It becomes a training label
  and the weights are updated by SGD and saved in `localStorage`, so the model adapts to the networks it sees.
- It estimates when degradation will start from where the forecast line crosses the threshold.

### 3. Policy engine (`client/src/pulse/policy.ts`)
The engine has four states: **GOOD → AT_RISK → DEGRADED → OFFLINE**. It moves to a worse state at once and only moves back after 3 good readings in a row. AT_RISK is entered at p ≥ 0.55 and left below 0.4, so the state does not flap.

| Dimension | GOOD | AT_RISK (predicted) | DEGRADED | OFFLINE |
|---|---|---|---|---|
| Resource loading | Lazy | **Prefetch next page, details, images** | Critical only | Cache only |
| API calls | Direct, outbox on failure | **Defer background calls** | Writes queued | Outbox |
| Sync frequency | 3s | 8s, deltas only | 20s | Paused, replayed on reconnect |
| Media quality | HD 960×540 | 480×270 | 240×135 | Cached copies |
| Compression | Off | **gzip > 1 KB** | gzip + downsampled sensor log | n/a |
| Caching | Network-first | Stale-while-revalidate | Cache-first | Cache-only |
| Computation | Server | **Server, Web Worker warmed up** | Web Worker | Web Worker |

### 4. Offline capability
- A **service worker** (`client/public/sw.js`) pre-caches the app shell from Vite's asset manifest.
- The **Cache Storage API** holds report data and images, used with the strategy the policy picks.
- An **IndexedDB outbox** (`client/src/adapters/outbox.ts`) stores writes and replays them in order on recovery. Replays are idempotent on the server, so nothing is lost or duplicated.

### 5. Network simulator and benchmark
Every request goes through `simFetch` (`client/src/pulse/sim.ts`), which adds the scenario's latency, bandwidth limit,
packet loss and outages on top of the real network. There are three scenarios: **entering a tunnel**, **network
handover (4G to 2G)** and **flaky café Wi-Fi**. The benchmark runs a scripted user (open reports, submit
reports, load more, run analysis) through the same scenario twice, first as a conventional reactive app, then with
WebPulse, and charts the difference.

Real network conditions work too. With no scenario running, the monitor measures the actual connection, so Chrome
DevTools throttling or turning Wi-Fi off is detected and handled the same way.

## Run locally

Requires Node.js 18+.

```bash
npm install
npm run build
npm start            # http://localhost:3001
```

For development with hot reload: `npm run dev`, then open http://localhost:5173. The service worker is only registered in production builds.

## Deploy (Render, free tier)

1. Push this folder to a GitHub repository.
2. On [render.com](https://render.com), choose **New → Blueprint** and select the repository. `render.yaml` sets everything up.
3. Wait for the build, then open the `.onrender.com` URL.

Free instances sleep after 15 minutes without traffic, so open the site about a minute before a demo.

## Project structure

```
server/            Express API: ping, probe, reports, sync, compute, telemetry, procedural photos
client/src/pulse/  engine, simulator, monitor, predictor, policy, scenarios
client/src/adapters/  cache, media, outbox, compression, compute router
client/src/workers/   analysis Web Worker
client/src/shared/    analysis code shared by the server and the worker
client/src/ui/        dashboard components
client/public/sw.js   service worker
```

## Tech

React 18, TypeScript, Vite, Express, Service Worker, Cache Storage, IndexedDB (`idb`), Web Workers,
CompressionStream, Network Information API. Nothing runs outside the browser and one Node process. There is no external API.
