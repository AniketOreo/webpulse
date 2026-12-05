// Signal scene, built the img2threejs way: a factory that returns a THREE.Group made from
// primitives, built in passes (blockout → structure → materials → interaction), with every
// procedural value seeded and a runtime on root.userData.sculptRuntime that the renderer drives.
//
// What it shows: your device on the left, the server on the right, and data packets travelling
// between them. The scene follows the live network state: packets slow and change colour as the
// signal weakens, the link fades when the connection is lost, a protective shell appears around
// the device when WebPulse is getting ready, and queued changes stack up beside it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export type SceneState = 'GOOD' | 'AT_RISK' | 'DEGRADED' | 'OFFLINE';

export interface SignalSceneSpec {
  seed: number;
  packetCount: number;
  palette: {
    ink: string;
    surface: string;
    hairline: string;
    screen: string;
    accent: string;
    risk: string;
    bad: string;
    offline: string;
  };
}

export interface SceneInput {
  state: SceneState;
  outbox: number;
  predictive: boolean;
}

export interface SignalRuntime {
  nodes: { device: THREE.Group; server: THREE.Group; link: THREE.Mesh; packets: THREE.InstancedMesh; shell: THREE.Group };
  /** Points to pin HTML labels to, in world space. */
  anchors: { device: THREE.Vector3; server: THREE.Vector3; link: THREE.Vector3 };
  /** Meshes that respond to the pointer. */
  hoverTargets: { device: THREE.Object3D[]; server: THREE.Object3D[] };
  update(dt: number, input: SceneInput, reducedMotion: boolean): void;
  dispose(): void;
}

export const DEFAULT_SPEC: SignalSceneSpec = {
  seed: 7,
  packetCount: 26,
  palette: {
    ink: '#171717',
    surface: '#f2f2f2',
    hairline: '#d4d4d4',
    screen: '#ffffff',
    accent: '#0070f3',
    risk: '#c26a0a',
    bad: '#c50000',
    offline: '#8f8f8f',
  },
};

const TARGETS: Record<SceneState, { speed: number; visible: number; shell: number; linkOpacity: number }> = {
  GOOD: { speed: 0.32, visible: 1, shell: 0, linkOpacity: 1 },
  AT_RISK: { speed: 0.2, visible: 0.75, shell: 0.55, linkOpacity: 0.9 },
  DEGRADED: { speed: 0.09, visible: 0.4, shell: 0.8, linkOpacity: 0.6 },
  OFFLINE: { speed: 0, visible: 0, shell: 1, linkOpacity: 0.18 },
};

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

export function createSignalSceneModel(spec: SignalSceneSpec = DEFAULT_SPEC): THREE.Group {
  const rand = seeded(spec.seed);
  const P = spec.palette;
  const root = new THREE.Group();
  root.name = 'SignalScene';
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  // ---- materials pass
  const inkMat = track(new THREE.MeshStandardMaterial({ color: P.ink, roughness: 0.45, metalness: 0.1 }));
  const surfaceMat = track(new THREE.MeshStandardMaterial({ color: P.surface, roughness: 0.7 }));
  const screenMat = track(new THREE.MeshStandardMaterial({ color: P.screen, roughness: 0.9 }));
  const rowMat = track(new THREE.MeshStandardMaterial({ color: '#e6e6e6', roughness: 0.9 }));
  const statusMat = track(new THREE.MeshStandardMaterial({ color: P.accent, roughness: 0.6 }));
  const hairMat = track(new THREE.LineBasicMaterial({ color: P.hairline }));
  const linkMat = track(new THREE.MeshStandardMaterial({ color: '#cfcfcf', roughness: 0.8, transparent: true }));
  const packetMat = track(new THREE.MeshStandardMaterial({ color: P.accent, roughness: 0.35 }));
  const shellMat = track(new THREE.MeshStandardMaterial({ color: P.accent, transparent: true, opacity: 0, roughness: 0.2, depthWrite: false }));
  const shellEdgeMat = track(new THREE.LineBasicMaterial({ color: P.accent, transparent: true, opacity: 0 }));
  const queueMat = track(new THREE.MeshStandardMaterial({ color: P.risk, roughness: 0.5 }));

  // ---- blockout + structure: the device (a phone)
  const device = new THREE.Group();
  device.name = 'device';
  const body = new THREE.Mesh(track(new RoundedBoxGeometry(0.95, 1.75, 0.12, 4, 0.13)), inkMat);
  const screen = new THREE.Mesh(track(new THREE.PlaneGeometry(0.8, 1.52)), screenMat);
  screen.position.z = 0.062;
  const statusBar = new THREE.Mesh(track(new THREE.PlaneGeometry(0.8, 0.07)), statusMat);
  statusBar.position.set(0, 0.725, 0.064);
  device.add(body, screen, statusBar);
  for (let i = 0; i < 4; i++) {
    // content rows on the screen: a feed of cards
    const row = new THREE.Mesh(track(new THREE.PlaneGeometry(0.66, 0.22)), rowMat);
    row.position.set(0, 0.45 - i * 0.32, 0.064);
    device.add(row);
  }
  device.position.set(-2.55, 0.15, 0);
  device.rotation.y = 0.38;
  root.add(device);

  // the protective shell that appears when WebPulse is getting ready
  const shell = new THREE.Group();
  const shellGeo = track(new RoundedBoxGeometry(1.3, 2.1, 0.55, 4, 0.22));
  shell.add(new THREE.Mesh(shellGeo, shellMat));
  shell.add(new THREE.LineSegments(track(new THREE.EdgesGeometry(shellGeo, 30)), shellEdgeMat));
  device.add(shell);

  // queued changes (the outbox) stack up beside the device
  const queue: THREE.Mesh[] = [];
  const queueGeo = track(new RoundedBoxGeometry(0.2, 0.12, 0.2, 2, 0.03));
  for (let i = 0; i < 5; i++) {
    const q = new THREE.Mesh(queueGeo, queueMat);
    q.position.set(0.78, -0.78 + i * 0.15, 0.05);
    q.scale.setScalar(0.001);
    device.add(q);
    queue.push(q);
  }

  // ---- the server: three rack units with indicator lights
  const server = new THREE.Group();
  server.name = 'server';
  const unitGeo = track(new RoundedBoxGeometry(1.45, 0.4, 1.0, 3, 0.05));
  const unitEdges = track(new THREE.EdgesGeometry(unitGeo, 25));
  const ledGeo = track(new THREE.SphereGeometry(0.035, 12, 8));
  const leds: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    const unit = new THREE.Mesh(unitGeo, surfaceMat);
    unit.position.y = -0.48 + i * 0.48;
    unit.add(new THREE.LineSegments(unitEdges, hairMat));
    for (let j = 0; j < 3; j++) {
      const m = track(new THREE.MeshStandardMaterial({ color: P.accent, roughness: 0.4 }));
      leds.push(m);
      const led = new THREE.Mesh(ledGeo, m);
      led.position.set(-0.52 + j * 0.12, 0, 0.505);
      unit.add(led);
    }
    for (let j = 0; j < 4; j++) {
      // vent slots
      const slot = new THREE.Mesh(track(new THREE.PlaneGeometry(0.06, 0.2)), inkMat);
      slot.position.set(0.25 + j * 0.11, 0, 0.502);
      unit.add(slot);
    }
    server.add(unit);
  }
  server.position.set(2.6, 0.1, 0);
  server.rotation.y = -0.42;
  root.add(server);

  // ---- the link between them
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.05, 0.55, 0.1),
    new THREE.Vector3(-1.1, 1.45, 0.55),
    new THREE.Vector3(1.1, 1.45, 0.55),
    new THREE.Vector3(1.9, 0.55, 0.2),
  ]);
  const link = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 96, 0.016, 8, false)), linkMat);
  root.add(link);

  // ---- packets: instanced spheres moving along the link
  const n = spec.packetCount;
  const packets = new THREE.InstancedMesh(track(new THREE.SphereGeometry(0.065, 16, 12)), packetMat, n);
  packets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const phases = Array.from({ length: n }, (_, i) => (i + rand() * 0.6) / n);
  const lanes = Array.from({ length: n }, () => (rand() - 0.5) * 0.08);
  root.add(packets);

  // ---- interaction pass: smoothed runtime values
  const cur = { speed: TARGETS.GOOD.speed, visible: 1, shell: 0, linkOpacity: 1, queue: 0 };
  const color = { packet: new THREE.Color(P.accent), status: new THREE.Color(P.accent) };
  const stateColor = (s: SceneState) => new THREE.Color(s === 'GOOD' ? P.accent : s === 'AT_RISK' ? P.risk : s === 'DEGRADED' ? P.bad : P.offline);
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const q0 = new THREE.Quaternion();
  let clock = 0;
  let travel = 0;

  const runtime: SignalRuntime = {
    nodes: { device, server, link, packets, shell },
    anchors: {
      device: new THREE.Vector3(-2.55, -1.2, 0),
      server: new THREE.Vector3(2.6, -1.0, 0),
      link: curve.getPoint(0.5).add(new THREE.Vector3(0, 0.32, 0)),
    },
    hoverTargets: { device: [body, screen], server: server.children },
    update(dt, input, reduced) {
      const target = TARGETS[input.state];
      // a conventional app never builds the shell: it cannot see trouble coming
      const shellTarget = input.predictive ? target.shell : 0;
      const k = reduced ? 1 : 1 - Math.exp(-dt * 3.5);
      cur.speed += (target.speed - cur.speed) * k;
      cur.visible += (target.visible - cur.visible) * k;
      cur.shell += (shellTarget - cur.shell) * k;
      cur.linkOpacity += (target.linkOpacity - cur.linkOpacity) * k;
      cur.queue += (Math.min(5, input.outbox) - cur.queue) * k;
      const sc = stateColor(input.state);
      color.packet.lerp(sc, k);
      color.status.lerp(sc, k);

      clock += dt;
      if (!reduced) travel += dt * cur.speed;

      packetMat.color.copy(color.packet);
      statusMat.color.copy(color.status);
      leds.forEach((m, i) => m.color.copy(input.state === 'OFFLINE' && i % 3 === 0 ? new THREE.Color(P.bad) : color.status));
      linkMat.opacity = cur.linkOpacity;
      shellMat.opacity = cur.shell * 0.1;
      shellEdgeMat.opacity = cur.shell * 0.55;
      shell.scale.setScalar(0.9 + cur.shell * 0.1);

      for (let i = 0; i < n; i++) {
        const u = (((phases[i] + travel) % 1) + 1) % 1;
        curve.getPoint(u, pos);
        pos.y += lanes[i];
        // packets thin out as the signal weakens; the ones near the ends fade first
        const shown = i / n < cur.visible ? 1 : 0;
        const edge = Math.min(1, Math.min(u, 1 - u) * 8);
        scl.setScalar(Math.max(0.0001, shown * edge));
        m4.compose(pos, q0, scl);
        packets.setMatrixAt(i, m4);
      }
      packets.instanceMatrix.needsUpdate = true;

      queue.forEach((q, i) => q.scale.setScalar(Math.max(0.001, Math.min(1, cur.queue - i))));
      if (!reduced) device.position.y = 0.15 + Math.sin(clock * 1.1) * 0.04;
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      packets.dispose();
    },
  };
  root.userData.sculptRuntime = runtime;
  return root;
}
