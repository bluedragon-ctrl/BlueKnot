import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as THREE from 'three/webgpu';
import type { Cylinder } from '../shapes/cylinder.ts';

export interface View {
  /** The graphics system in use, for display and tests. */
  readonly backend: 'WebGPU' | 'WebGL 2';
}

export interface ViewOptions {
  readonly forceWebGL: boolean;
}

/** Creates the 3D view inside `container` and keeps drawing it. */
export async function createView(
  container: HTMLElement,
  cylinder: Cylinder,
  options: ViewOptions,
): Promise<View> {
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: options.forceWebGL });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  await renderer.init();
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd9d5cd);
  addLights(scene);
  addFloor(scene, -cylinder.height / 2 - 12);
  addCylinder(scene, cylinder);

  const camera = new THREE.PerspectiveCamera(35, 1, 1, 1000);
  camera.position.set(60, 45, 150);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 50;
  controls.maxDistance = 300;
  // Keeps the camera above the floor, even fully zoomed out.
  controls.maxPolarAngle = Math.PI * 0.55;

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
  return { backend: usesWebGPU ? 'WebGPU' : 'WebGL 2' };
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
