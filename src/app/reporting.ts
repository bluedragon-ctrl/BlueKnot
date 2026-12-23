import type { Vec3 } from '../model/geometry.ts';
import { ropeWidth } from '../model/tie.ts';
import type { ScreenPoint, View } from '../render/view.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { createReport, type ProblemReport, type Spot } from './report.ts';
import type { Tying } from './tying.ts';

/** How far beside a rope a click still means that rope, in pixels. */
const TOLERANCE = 12;
/** A press that moves less than this is a click. More rotates the view. In pixels. */
const CLICK = 5;

export interface ReportingOptions {
  readonly app: ProblemReport['app'];
  readonly onMessage: (text: string) => void;
  /** Called when the user cancels. */
  readonly onClose: () => void;
}

/** Lets the user mark a problem and save it as a file. Ropes stay as they are meanwhile. */
export function connectReporting(
  view: View,
  tying: Tying,
  part: ShapePart,
  { app, onMessage, onClose }: ReportingOptions,
): { readonly isOpen: boolean } {
  const open = find('#report', HTMLButtonElement);
  const controls = find('#controls', HTMLFormElement);
  const panel = find('#report-panel', HTMLFormElement);
  const note = find('#note', HTMLTextAreaElement);
  const cancel = find('#report-cancel', HTMLButtonElement);
  let spot: Spot | undefined;
  let pressed: { readonly id: number; readonly at: ScreenPoint } | undefined;

  const show = () => {
    if (!panel.hidden) return;
    if (tying.busy) {
      onMessage('Wait until the ropes rest, then report the problem');
      return;
    }
    controls.inert = true;
    panel.hidden = false;
    view.setHighlight(null);
    onMessage('Click the place that looks wrong');
  };
  const hide = () => {
    panel.hidden = true;
    controls.inert = false;
    note.value = '';
    spot = undefined;
    pressed = undefined;
    view.setMarker(null);
  };
  const close = () => {
    hide();
    onClose();
  };

  const save = async () => {
    try {
      const report = createReport(tying, {
        app,
        note: note.value.trim(),
        ...(spot && { spot }),
        eye: view.sightLine({ x: 0, y: 0 }).eye,
        picture: view.capture(),
      });
      const name = `blueknot-report-${timestamp(new Date())}.json.gz`;
      hide();
      download(await compress(JSON.stringify(report)), name);
      onMessage(`Saved ${name} in your downloads`);
    } catch (error) {
      console.error(error);
      onMessage('The report could not be saved');
    }
  };

  const place = (event: PointerEvent): ScreenPoint => {
    const { left, top } = view.element.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  view.element.addEventListener('pointerdown', (event) => {
    if (panel.hidden || event.button !== 0) return;
    pressed = { id: event.pointerId, at: place(event) };
  });
  view.element.addEventListener('pointerup', (event) => {
    if (panel.hidden || pressed?.id !== event.pointerId) return;
    const at = place(event);
    const isClick = Math.hypot(at.x - pressed.at.x, at.y - pressed.at.y) < CLICK;
    pressed = undefined;
    if (!isClick) return;
    spot = findSpot(view, tying, part, at);
    view.setMarker(spot.point);
    onMessage('Marked. Click again to change it, or save the report');
  });

  open.addEventListener('click', show);
  cancel.addEventListener('click', close);
  panel.addEventListener('submit', (event) => {
    event.preventDefault();
    void save();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) close();
    const isPlain = !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (event.code !== 'KeyR' || !isPlain || !panel.hidden) return;
    // Otherwise the letter also ends up in the note.
    event.preventDefault();
    show();
  });
  open.disabled = false;
  return {
    get isOpen() {
      return !panel.hidden;
    },
  };
}

/** The visible rope nearest to a place on screen, or the surface when there is none. */
function findSpot(view: View, tying: Tying, part: ShapePart, at: ScreenPoint): Spot {
  const { eye, direction } = view.sightLine(at);
  const { network, lines } = tying.scene;
  let best: { rope: string; point: Vec3; distance: number } | undefined;
  for (const { rope, points } of lines) {
    const spec = network.ropes.get(rope);
    const width = spec ? ropeWidth(spec) : 0;
    for (let i = 0; i < points.length; i += 3) {
      const [x = 0, y = 0, z = 0] = points.subarray(i, i + 3);
      const point = { x, y, z };
      if (!view.isFacing(point)) continue;
      const seen = view.toScreen(point);
      const beside = view.toScreen({ x, y: y + 1, z });
      const pixels = Math.hypot(beside.x - seen.x, beside.y - seen.y);
      const distance = Math.hypot(seen.x - at.x, seen.y - at.y);
      if (distance > TOLERANCE + (width / 2) * pixels) continue;
      if (!best || distance < best.distance) best = { rope, point, distance };
    }
  }
  if (best) return { at: part.toSurface(best.point), point: best.point, rope: best.rope };
  const surface = part.lookAt(eye, direction);
  return { at: surface, point: part.toPoint(surface) };
}

/** Compressed, because the positions are long. */
async function compress(text: string): Promise<Blob> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Some browsers start reading the file a little later.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Local date and time, usable in a file name. */
function timestamp(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return `${day}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
}

function find<T extends HTMLElement>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) throw new Error(`index.html is missing ${selector}`);
  return element;
}
