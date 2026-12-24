import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as THREE from 'three/webgpu';
import type { Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import type { Cylinder } from '../shapes/cylinder.ts';
import type { RopeLine } from '../solver/layRopes.ts';
import {
  createHighlight,
  createKnotHighlight,
  createKnots,
  createMarker,
  createRope,
  disposeRopes,
  type Highlight,
  type KnotHighlight,
} from './rope.ts';

/** A place on screen, in pixels from the top left corner of the view. */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface View {
  /** The graphics system in use, for display and tests. */
  readonly backend: 'WebGPU' | 'WebGL 2';
  /** Receives pointer events for the 3D scene. */
  readonly element: HTMLElement;
  /** Replaces all ropes and knots on screen. Lines that are the same object are not redrawn. */
  setRopes(network: Network, ropes: readonly RopeLine[]): void;
  /** Marks a stretch of rope, or nothing. */
  setHighlight(highlight: Highlight | null): void;
  /** Marks all rope of a knot, or nothing. */
  setKnot(knot: KnotHighlight | null): void;
  /** Puts a ring around a place, or removes it. */
  setMarker(point: Vec3 | null): void;
  /** What is on screen now, as a JPEG data URL. */
  capture(): string;
  toScreen(point: Vec3): ScreenPoint;
  /** Whether a point on the surface is on the side facing the camera. */
  isFacing(point: Vec3): boolean;
  /** The line of sight through a place on screen. */
  sightLine(at: ScreenPoint): { readonly eye: Vec3; readonly direction: Vec3 };
  /** Rotates the view as if dragged by this many pixels. */
  turn(dx: number, dy: number): void;
  /** Turns and zooms back to how the view was at the start. */
  resetView(): void;
}

export interface ViewContent {
  readonly cylinder: Cylinder;
  readonly network: Network;
  readonly ropes: readonly RopeLine[];
}

export interface ViewOptions {
  readonly forceWebGL: boolean;
  /** Called when the graphics system stops, for example after a driver restart. */
  readonly onStopped: () => void;
}

/** Longer side of a captured picture, in pixels. */
const LARGEST_PICTURE = 1600;

/** Creates the 3D view inside `container` and keeps drawing it. */
export async function createView(
  container: HTMLElement,
  { cylinder, network, ropes }: ViewContent,
  options: ViewOptions,
): Promise<View> {
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: options.forceWebGL });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.onDeviceLost = (info) => {
    console.error('Graphics stopped:', info.message);
    renderer.setAnimationLoop(null);
    options.onStopped();
  };
  await renderer.init();
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd9d5cd);
  addLights(scene);
  addFloor(scene, -cylinder.height / 2 - 12);
  addCylinder(scene, cylinder);

  const drawn = new Map<string, { source: unknown; group: THREE.Group }>();
  let current = { network, ropes };
  const remove = (key: string) => {
    const old = drawn.get(key);
    if (!old) return;
    scene.remove(old.group);
    disposeRopes(old.group);
    drawn.delete(key);
  };
  const draw = (key: string, source: unknown, create: () => THREE.Group) => {
    if (drawn.get(key)?.source === source) return;
    remove(key);
    const group = create();
    drawn.set(key, { source, group });
    scene.add(group);
  };
  const setRopes = (newNetwork: Network, newRopes: readonly RopeLine[]) => {
    current = { network: newNetwork, ropes: newRopes };
    for (const line of newRopes) {
      draw(`rope ${line.rope}`, line, () => createRope(newNetwork, line, cylinder));
    }
    const knots = [...newNetwork.nodes.values()].filter((node) => node.kind === 'knot');
    draw('knots', JSON.stringify([knots, [...newNetwork.ropes.values()]]), () =>
      createKnots(newNetwork, cylinder),
    );
  };
  setRopes(network, ropes);

  const camera = new THREE.PerspectiveCamera(35, 1, 1, 1000);
  camera.position.set(35, 25, 155);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  // The right button always rotates, also where the left one would take a rope.
  controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
  controls.minDistance = 50;
  controls.maxDistance = 300;
  // Keeps the camera above the floor, even fully zoomed out.
  controls.maxPolarAngle = Math.PI * 0.55;
  controls.saveState();

  const resize = () => {
    const { clientWidth, clientHeight } = container;
    if (clientWidth === 0 || clientHeight === 0) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);
  resize();

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });

  const usesWebGPU = 'isWebGPUBackend' in renderer.backend;
  return {
    backend: usesWebGPU ? 'WebGPU' : 'WebGL 2',
    element: renderer.domElement,
    setRopes,
    setHighlight(highlight) {
      const line = current.ropes.find((l) => l.rope === highlight?.rope);
      if (!highlight || !line) {
        remove('highlight');
        return;
      }
      draw('highlight', highlight, () =>
        createHighlight(current.network, line, highlight, cylinder),
      );
    },
    setKnot(knot) {
      const line = current.ropes.find((l) => l.rope === knot?.rope);
      if (knot && line)
        draw('knot', knot, () => createKnotHighlight(current.network, line, knot, cylinder));
      else remove('knot');
    },
    setMarker(point) {
      if (point) draw('marker', point, () => createMarker(point, cylinder));
      else remove('marker');
    },
    capture() {
      // The picture is only readable right after drawing it.
      renderer.render(scene, camera);
      const { width, height } = renderer.domElement;
      const scale = Math.min(1, LARGEST_PICTURE / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No 2D canvas');
      context.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.85);
    },
    toScreen(point) {
      camera.updateMatrixWorld();
      const { x, y } = new THREE.Vector3(point.x, point.y, point.z).project(camera);
      const { clientWidth, clientHeight } = container;
      return { x: ((x + 1) / 2) * clientWidth, y: ((1 - y) / 2) * clientHeight };
    },
    isFacing(point) {
      const { x, y, z } = cylinder.normal(point);
      const towards = camera.position.clone().sub(new THREE.Vector3(point.x, point.y, point.z));
      return towards.dot(new THREE.Vector3(x, y, z)) > 0;
    },
    sightLine({ x, y }) {
      camera.updateMatrixWorld();
      const { clientWidth, clientHeight } = container;
      const direction = new THREE.Vector3(
        (x / clientWidth) * 2 - 1,
        1 - (y / clientHeight) * 2,
        0.5,
      )
        .unproject(camera)
        .sub(camera.position)
        .normalize();
      return { eye: camera.position.clone(), direction };
    },
    turn(dx, dy) {
      // The same speed and limits as the normal rotation.
      const angle = (2 * Math.PI) / container.clientHeight;
      const offset = camera.position.clone().sub(controls.target);
      const position = new THREE.Spherical().setFromVector3(offset);
      position.theta -= dx * angle;
      position.phi = Math.min(Math.max(position.phi - dy * angle, 0.01), controls.maxPolarAngle);
      camera.position.setFromSpherical(position).add(controls.target);
      camera.lookAt(controls.target);
    },
    resetView() {
      // Without this, a rotation that is still coasting would carry on from the start.
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = true;
      controls.reset();
    },
  };
}

function addLights(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f70, 1.6));
  const sun = new THREE.DirectionalLight(0xfff2df, 3);
  sun.position.set(-70, 110, 90);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -90;
  sun.shadow.camera.right = sun.shadow.camera.top = 90;
  sun.shadow.camera.far = 350;
  sun.shadow.normalBias = 0.3;
  scene.add(sun);
}

function addFloor(scene: THREE.Scene, y: number): void {
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(400, 64),
    new THREE.ShadowMaterial({ opacity: 0.22 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = y;
  floor.receiveShadow = true;
  scene.add(floor);
}

function addCylinder(scene: THREE.Scene, cylinder: Cylinder): void {
  const { radius, height } = cylinder;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 96),
    new THREE.MeshStandardMaterial({ color: 0xb98a5a, roughness: 0.65 }),
  );
  body.castShadow = true;
  body.receiveShadow = true;
  scene.add(body);

  // Faint guide lines make rotation visible on an otherwise even surface.
  const material = new THREE.LineBasicMaterial({ color: 0x5c4025 });
  const lift = 1 + 0.05 / radius;
  for (let i = 0; i < 8; i++) {
    const ends = [0, 1].map((v) => {
      const point = cylinder.toPoint({ part: cylinder.name, u: i / 8, v });
      return new THREE.Vector3(point.x * lift, point.y, point.z * lift);
    });
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ends), material));
  }
}
