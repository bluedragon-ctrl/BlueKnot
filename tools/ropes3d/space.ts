/**
 * Tests the 3D ropes away from any surface, in `docs/ropes3d/free-space.jpg`.
 *
 *   npm run ropes3d:space
 *
 * A blue rope runs around a round and a square post, and crosses itself in the gap between them. A
 * red one hangs from two hooks in the air and is knotted around the blue one. Both are tightened.
 */
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { tiedBy, type Visit } from '../../src/app/knotIdentity.ts';
import type { Vec3 } from '../../src/model/geometry.ts';
import { createCylinder } from '../../src/shapes/cylinder.ts';
import type { ShapePart } from '../../src/shapes/shape.ts';
import { Ropes, type StrandInput } from '../../src/solver/ropes3d.ts';
import { deepest, sharpest, strandsNow } from './lift.ts';

/** From the middle to the axis of each post, and half the width of a post. */
const AWAY = 22;
const HALF = 8;
const HEIGHT = 56;

type Solid = Pick<ShapePart, 'distance' | 'normal'>;

const post = createCylinder(HALF, HEIGHT);
const round: Solid = {
  distance: (p) => post.distance({ ...p, x: p.x + AWAY }),
  normal: (p) => post.normal({ ...p, x: p.x + AWAY }),
};
const square: Solid = {
  distance(p) {
    const { x, y, z } = beside(p);
    const outside = Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0));
    return outside + Math.min(Math.max(x, y, z), 0);
  },
  normal(p) {
    const { x, y, z } = beside(p);
    const side = [Math.sign(p.x - AWAY) || 1, Math.sign(p.y) || 1, Math.sign(p.z) || 1] as const;
    const most = Math.max(x, y, z);
    const out =
      most > 0
        ? [Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)]
        : [x, y, z].map((d) => (d === most ? 1 : 0));
    const size = Math.hypot(...out);
    const [a = 0, b = 0, c = 0] = out.map((d, i) => (d * (side[i] as number)) / size);
    return { x: a, y: b, z: c };
  },
};
const beside = (p: Vec3) => ({
  x: Math.abs(p.x - AWAY) - HALF,
  y: Math.abs(p.y) - HEIGHT / 2,
  z: Math.abs(p.z) - HALF,
});
/** Several solids together. The nearest one counts, so the solver needs to know nothing about it. */
const both: Solid = {
  distance: (p) => Math.min(round.distance(p), square.distance(p)),
  normal: (p) => (round.distance(p) < square.distance(p) ? round : square).normal(p),
};

/** In turns around a post, from its right side towards the camera. */
const around = (centre: number, radius: number, turn: number, y: number): Vec3 => ({
  x: centre + Math.cos(turn * 2 * Math.PI) * radius,
  y,
  z: Math.sin(turn * 2 * Math.PI) * radius,
});
const steps = (count: number) => Array.from({ length: count + 1 }, (_, i) => i / count);

function blueLine(thickness: number): Vec3[] {
  const near = HALF + thickness / 2;
  const wide = 13;
  return [
    around(-AWAY, near, 0.5, 3),
    ...steps(12).map((t) => around(-AWAY, wide, 0.45 - t * 0.33, 3)),
    ...steps(30).map((t) => around(AWAY, wide + 2, 0.62 + t * 0.76, 3 - t * 6)),
    ...steps(12).map((t) => around(-AWAY, wide, -0.12 - t * 0.33, -3)),
    around(-AWAY, near, -0.5, -3),
  ];
}

/** A loop around the blue rope. Above it, both sides wind around each other: an overhand knot. */
function redLine(): Vec3[] {
  // From one side to the other. One starts above and ends below, and the other the opposite way.
  const side = (start: number) =>
    steps(40).map((t): Vec3 => {
      const angle = (start + t * 3) * Math.PI;
      return { x: Math.sin(angle) * 2, y: 13 + Math.cos(angle) * 2, z: -7 + t * 14 };
    });
  const loop = steps(40).map((t): Vec3 => {
    const angle = (0.82 - t * 1.64) * Math.PI;
    return { x: 0, y: -Math.cos(angle) * 13, z: Math.sin(angle) * 13 };
  });
  return [{ x: 0, y: 27, z: -26 }, ...side(0), ...loop, ...side(1), { x: 0, y: 27, z: 26 }];
}

const flat = (points: readonly Vec3[]) => points.flatMap(({ x, y, z }) => [x, y, z]);

/** The knot value of one strand, seen from the front. */
function knotValue({ name, points }: StrandInput): number {
  const at = (i: number) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]] as Triple;
  type Triple = [number, number, number];
  // A direction that is not along any part of these ropes.
  const seen = Array.from({ length: points.length / 3 }, (_, i) => {
    const [x, y, z] = at(i);
    return { a: z + 0.31 * x, b: y + 0.17 * x, height: x - 0.31 * z - 0.17 * y };
  });
  const visits: Visit[] = [];
  let crossing = 0;
  for (let i = 0; i < seen.length - 1; i++) {
    for (let j = 0; j < i - 1; j++) {
      const [p, p2, q, q2] = [seen[i], seen[i + 1], seen[j], seen[j + 1]] as [
        Seen,
        Seen,
        Seen,
        Seen,
      ];
      const [a, b] = [p2.a - p.a, p2.b - p.b];
      const [c, d] = [q2.a - q.a, q2.b - q.b];
      const area = a * d - b * c;
      const s = ((q.a - p.a) * d - (q.b - p.b) * c) / area;
      const t = ((q.a - p.a) * b - (q.b - p.b) * a) / area;
      if (!(s >= 0 && s < 1 && t >= 0 && t < 1)) continue;
      const under = p.height + (p2.height - p.height) * s < q.height + (q2.height - q.height) * t;
      const sign = area > 0 === under ? 1 : -1;
      const own = { rope: name, other: name, crossing, sign };
      visits.push({ ...own, at: i + s, under }, { ...own, at: j + t, under: !under });
      crossing++;
    }
  }
  type Seen = (typeof seen)[number];
  return tiedBy(
    visits.sort((x, y) => x.at - y.at),
    [name],
    [],
  ).own;
}

const looks: { label: string; strands: StrandInput[] }[] = [];
for (const thickness of [0.6, 1.2]) {
  const blue = { name: 'blue', points: flat(blueLine(thickness)), thickness };
  const red = { name: 'red', points: flat(redLine()), thickness };
  const ropes = new Ropes([blue, red], both as ShapePart);
  const label = `${thickness * 10} mm`;
  if (thickness === 0.6) looks.push({ label: 'as laid', strands: strandsNow(ropes) });
  const start = knotValue(strandsNow(ropes)[1] as StrandInput);
  const started = performance.now();
  for (let i = 0; i < 150; i++) ropes.round(0.4);
  if (thickness === 0.6)
    looks.push({ label: `after 150 rounds, ${label}`, strands: strandsNow(ropes) });
  let rounds = 150;
  for (let last = Number.POSITIVE_INFINITY; last - ropes.length > 0.05 && rounds < 4000; ) {
    last = ropes.length;
    for (let i = 0; i < 100; i++) ropes.round(0.4);
    rounds += 100;
  }
  const seconds = (performance.now() - started) / 1000;
  const now = strandsNow(ropes);
  looks.push({ label: `tight, ${label}`, strands: now });
  const inside = Math.max(
    ...now.map(({ points }) => {
      let most = 0;
      for (let k = 0; k < points.length; k += 3) {
        const p = { x: points[k], y: points[k + 1], z: points[k + 2] } as Vec3;
        most = Math.max(most, thickness / 2 - both.distance(p));
      }
      return most / thickness;
    }),
  );
  console.log(
    [
      label.padEnd(6),
      `${rounds} rounds, ${seconds.toFixed(1)} s`,
      `strands overlap ${(deepest(now) * 100).toFixed(1)}%`,
      `inside the posts ${(inside * 100).toFixed(1)}%`,
      `sharpest bend ${sharpest(now).toFixed(2)}`,
      `red knot ${start} before, ${knotValue(now[1] as StrandInput)} after (3 is an overhand knot)`,
    ].join(', '),
  );
}

const SIZE = 460;
const server = await createServer({ logLevel: 'error', server: { port: 0 } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const base = server.resolvedUrls?.local[0];
  const page = await browser.newPage({
    viewport: { width: SIZE * looks.length, height: SIZE + 26 },
  });
  page.on('pageerror', (error) => console.error(error));
  await page.route('**/pictures.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<body style="margin:0;display:flex;font:15px sans-serif;background:white">',
    }),
  );
  await page.goto(`${base}pictures.html`);
  const items = looks.map(({ label, strands }) => ({
    label,
    strands: strands.map(({ name, points, thickness }) => ({
      name,
      thickness,
      points: Array.from(points),
    })),
  }));
  await page.evaluate(
    async ({ items, base, size, away, half, height }) => {
      const load = (file: string) => import(/* @vite-ignore */ `${base}${file}`);
      const THREE = (await load('@id/three/webgpu')) as typeof import('three/webgpu');
      const { createRope } = (await load(
        'src/render/rope.ts',
      )) as typeof import('../../src/render/rope.ts');
      const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: true });
      await renderer.init();
      renderer.setPixelRatio(1);
      renderer.setSize(size, size);
      renderer.shadowMap.enabled = true;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xd9d5cd);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f72, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 2.6);
      sun.position.set(40, 80, 70);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 250 });
      scene.add(sun);
      const wood = new THREE.MeshStandardMaterial({ color: 0xc89a62, roughness: 0.7 });
      const metal = new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.4 });
      const add = (shape: import('three/webgpu').BufferGeometry, x: number, y = 0, z = 0) => {
        const mesh = new THREE.Mesh(shape, shape.type === 'SphereGeometry' ? metal : wood);
        mesh.position.set(x, y, z);
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
      };
      add(new THREE.CylinderGeometry(half, half, height, 64), -away);
      add(new THREE.BoxGeometry(2 * half, height, 2 * half), away);
      for (const z of [-26, 26]) add(new THREE.SphereGeometry(1.1, 24, 16), 0, 27, z);
      let shown: import('three/webgpu').Object3D[] = [];
      for (const { label, strands } of items) {
        scene.remove(...shown);
        shown = [];
        for (const { name, thickness, points } of strands) {
          const rope = { id: name, thickness, strands: 1, length: 0 };
          const section = { rope: name, from: '', to: '', slack: 0, route: [] };
          const network = {
            nodes: new Map(),
            ropes: new Map([[name, rope]]),
            sections: name === 'red' ? [section] : [],
            pulls: [],
          };
          const line = { rope: name, points: Float64Array.from(points), sections: [] };
          const part = { normal: () => ({ x: 0, y: 1, z: 0 }) };
          shown.push(
            createRope(
              network as unknown as Parameters<typeof createRope>[0],
              line,
              part as unknown as Parameters<typeof createRope>[2],
            ),
          );
        }
        scene.add(...shown);
        const camera = new THREE.PerspectiveCamera(32, 1, 1, 500);
        camera.position.set(45, 34, 112);
        camera.lookAt(3, 1, 0);
        // The first pictures lack parts that are still being prepared.
        for (let i = 0; i < 10; i++) {
          renderer.render(scene, camera);
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        renderer.render(scene, camera);
        const picture = new Image();
        picture.src = renderer.domElement.toDataURL();
        await picture.decode();
        const cell = document.createElement('div');
        const text = document.createElement('div');
        text.textContent = label;
        text.style.cssText = 'height:26px;line-height:26px;padding-left:8px';
        cell.append(text, picture);
        document.body.append(cell);
      }
    },
    { items, base, size: SIZE, away: AWAY, half: HALF, height: HEIGHT },
  );
  await page.screenshot({ path: 'docs/ropes3d/free-space.jpg', type: 'jpeg', quality: 85 });
} finally {
  await browser.close();
  await server.close();
}
