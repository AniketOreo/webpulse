// Renderer, camera, lights and pointer handling for the signal scene. Loaded lazily, so
// Three.js never delays the dashboard itself.
import * as THREE from 'three';
import { createSignalSceneModel, DEFAULT_SPEC, type SceneInput, type SignalRuntime } from './signalScene';

export type HoverTarget = 'device' | 'server' | null;

export interface MountOptions {
  getInput(): SceneInput;
  labels: { device: HTMLElement; server: HTMLElement; link: HTMLElement };
  onHover(target: HoverTarget): void;
  onClick(target: Exclude<HoverTarget, null>): void;
}

export function mountScene(container: HTMLElement, opts: MountOptions): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight('#ffffff', '#d8d8d8', 1.7));
  const sun = new THREE.DirectionalLight('#ffffff', 1.9);
  sun.position.set(3, 6, 5);
  scene.add(sun);

  const model = createSignalSceneModel(DEFAULT_SPEC);
  scene.add(model);
  const rt = model.userData.sculptRuntime as SignalRuntime;

  let baseZ = 10;
  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // fit the whole scene (about 8 units wide, 3.6 tall) at any aspect ratio
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    baseZ = Math.max(2.1 / t, 4.3 / (t * camera.aspect));
    camera.updateProjectionMatrix();
    dirty = true;
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  // pointer: gentle camera parallax plus hover and click on the device and server
  const pointer = new THREE.Vector2();
  const look = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  let hasPointer = false;
  let hovered: HoverTarget = null;
  let dirty = true;
  const onMove = (e: PointerEvent) => {
    const r = container.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    hasPointer = true;
    dirty = true;
  };
  const onLeave = () => {
    hasPointer = false;
    pointer.set(0, 0);
    dirty = true;
  };
  const onClick = () => {
    if (hovered) opts.onClick(hovered);
  };
  container.addEventListener('pointermove', onMove);
  container.addEventListener('pointerleave', onLeave);
  container.addEventListener('click', onClick);

  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let visible = true;
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });
  io.observe(container);

  const project = new THREE.Vector3();
  const placeLabel = (el: HTMLElement, at: THREE.Vector3) => {
    project.copy(at).project(camera);
    const x = ((project.x + 1) / 2) * container.clientWidth;
    const y = ((1 - project.y) / 2) * container.clientHeight;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
  };

  let lastKey = '';
  let last = performance.now();
  let raf = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) {
      last = now;
      return;
    }
    // rAF timestamps can be slightly earlier than performance.now() taken at mount
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    const input = opts.getInput();
    const reduced = reducedQuery.matches;
    const key = `${input.state}|${input.outbox}|${input.predictive}`;
    // with reduced motion, only draw when something actually changed
    if (reduced && !dirty && key === lastKey) return;
    lastKey = key;
    dirty = false;

    rt.update(dt, input, reduced);

    const lk = reduced ? 1 : 1 - Math.exp(-dt * 4);
    look.x += ((hasPointer ? pointer.x : 0) - look.x) * lk;
    look.y += ((hasPointer ? pointer.y : 0) - look.y) * lk;
    camera.position.set(look.x * 0.9, 1.0 + look.y * 0.45, baseZ);
    camera.lookAt(0, 0.35, 0);

    let next: HoverTarget = null;
    if (hasPointer) {
      ray.setFromCamera(pointer, camera);
      if (ray.intersectObjects(rt.hoverTargets.device, true).length) next = 'device';
      else if (ray.intersectObjects(rt.hoverTargets.server, true).length) next = 'server';
    }
    if (next !== hovered) {
      hovered = next;
      container.style.cursor = hovered ? 'pointer' : '';
      opts.onHover(hovered);
    }
    // the hovered object lifts slightly; the pointer target itself stays put
    const lift = (g: THREE.Object3D, on: boolean) => g.scale.setScalar(g.scale.x + ((on ? 1.05 : 1) - g.scale.x) * lk);
    lift(rt.nodes.device, hovered === 'device');
    lift(rt.nodes.server, hovered === 'server');

    renderer.render(scene, camera);
    placeLabel(opts.labels.device, rt.anchors.device);
    placeLabel(opts.labels.server, rt.anchors.server);
    placeLabel(opts.labels.link, rt.anchors.link);
  };
  resize();
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    container.removeEventListener('pointermove', onMove);
    container.removeEventListener('pointerleave', onLeave);
    container.removeEventListener('click', onClick);
    rt.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}
