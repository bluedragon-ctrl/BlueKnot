/** Close-ups of tied knots, drawn by the app's own view in the installed Chrome. */
import { mkdirSync } from 'node:fs';
import { type Browser, chromium } from '@playwright/test';
import { createServer } from 'vite';
import { findVisits } from '../src/app/knotIdentity.ts';
import { cylinder } from '../src/app/knotRoutes.ts';
import type { Scene } from '../src/app/tying.ts';
import type { Vec3 } from '../src/model/geometry.ts';

export interface Picture {
  readonly label: string;
  readonly scene: Scene;
  /** The picture shows the place where the knot is in this scene, or this place. */
  readonly around: Scene | Vec3;
}

/** Size of a close-up, in pixels, and how much of the object it shows, in centimetres. */
const SIZE = 340;
const SHOWN = 24;
/** Pages drawing at the same time. */
const PAGES = 4;

/** Saves one row of close-ups for every entry, as `<folder>/<name>.jpg`. */
export async function savePictures(
  folder: string,
  rows: ReadonlyMap<string, readonly Picture[]>,
): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const server = await createServer({ logLevel: 'error', server: { port: 0 } });
  await server.listen();
  const base = server.resolvedUrls?.local[0];
  if (!base) throw new Error('The local server did not start');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const waiting = [...rows];
    // The first page alone lets the server prepare its files once.
    const first = waiting.shift();
    if (first) await saveRow(browser, base, `${folder}/${fileName(first[0])}`, first[1]);
    const work = async () => {
      for (let row = waiting.shift(); row; row = waiting.shift()) {
        await saveRow(browser, base, `${folder}/${fileName(row[0])}`, row[1]);
      }
    };
    await Promise.all(Array.from({ length: PAGES }, work));
  } finally {
    await browser.close();
    await server.close();
  }
}

export const fileName = (knot: string) => `${knot.replaceAll(' ', '-')}.jpg`;

async function saveRow(browser: Browser, base: string, path: string, pictures: readonly Picture[]) {
  const viewport = { width: SIZE * pictures.length, height: SIZE + 26 };
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (error) => console.error(error));
  await page.route('**/pictures.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' }),
  );
  await page.goto(`${base}pictures.html`);
  const items = pictures.map(({ label, scene, around }) => ({
    label,
    centre: 'network' in around ? middle(around) : around,
    nodes: [...scene.network.nodes],
    ropes: [...scene.network.ropes],
    sections: scene.network.sections,
    lines: scene.lines.map((line) => ({
      ...line,
      points: [...line.points],
      ...(line.along && { along: [...line.along] }),
    })),
  }));
  await page.evaluate(
    async ({ items, base, size, shown, radius, height }) => {
      const load = (file: string) => import(/* @vite-ignore */ `${base}src/${file}`);
      const { createView } = (await load(
        'render/view.ts',
      )) as typeof import('../src/render/view.ts');
      const shapes = (await load(
        'shapes/cylinder.ts',
      )) as typeof import('../src/shapes/cylinder.ts');
      const cylinder = shapes.createCylinder(radius, height);
      // The whole view is much larger than the part that is kept. It shows about 100 cm.
      const whole = Math.round((size * 100) / shown);
      const holder = document.createElement('div');
      holder.style.cssText = `position:absolute;left:-9999px;width:${whole}px;height:${whole}px`;
      document.body.append(holder);
      document.body.style.cssText = 'margin:0;display:flex;font:15px sans-serif;background:white';
      for (const { label, centre, nodes, ropes, sections, lines } of items) {
        const network = { nodes: new Map(nodes), ropes: new Map(ropes), sections, pulls: [] };
        const drawn = lines.map((line) => ({ ...line, points: new Float64Array(line.points) }));
        const view = await createView(
          holder,
          { cylinder, network, ropes: drawn } as unknown as Parameters<typeof createView>[1],
          { forceWebGL: true, onStopped: () => {} },
        );
        // From where the camera starts to straight in front of the knot, a little from above.
        const { eye } = view.sightLine({ x: whole / 2, y: whole / 2 });
        const perPixel = (2 * Math.PI) / whole;
        const turn = Math.atan2(eye.x, eye.z) - Math.atan2(centre.x, centre.z);
        view.turn(turn / perPixel, 0);
        await new Promise((resolve) => setTimeout(resolve, 300));
        const picture = new Image();
        picture.src = view.capture();
        await picture.decode();
        const at = view.toScreen(centre);
        const scale = picture.width / whole;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const from = [(at.x - size / 2) * scale, (at.y - size / 2) * scale] as const;
        canvas
          .getContext('2d')
          ?.drawImage(picture, ...from, size * scale, size * scale, 0, 0, size, size);
        view.element.remove();
        const cell = document.createElement('div');
        const text = document.createElement('div');
        text.textContent = label;
        text.style.cssText = 'height:26px;line-height:26px;padding-left:8px';
        cell.append(text, canvas);
        document.body.append(cell);
      }
    },
    {
      items,
      base,
      size: SIZE,
      shown: SHOWN,
      radius: cylinder.radius,
      height: cylinder.height,
    },
  );
  await page.screenshot({ path, type: 'jpeg', quality: 80 });
  await page.close();
}

/** Between the places where the red rope crosses itself, or other ropes when it does not. */
function middle(scene: Scene): Vec3 {
  const line = scene.flat.find((l) => l.along);
  if (!line) throw new Error('There is no loose rope');
  const visits = findVisits(scene, cylinder).filter((v) => v.rope === line.rope);
  const own = visits.filter((v) => v.other === line.rope);
  const chosen = own.length > 0 ? own : visits;
  const total = { x: 0, y: 0, z: 0 };
  for (const { at } of chosen) {
    const i = Math.floor(at) * 3;
    total.x += (line.points[i] as number) / chosen.length;
    total.y += (line.points[i + 1] as number) / chosen.length;
    total.z += (line.points[i + 2] as number) / chosen.length;
  }
  return total;
}
