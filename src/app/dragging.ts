import type { Vec3 } from '../model/geometry.ts';
import { ropeWidth } from '../model/tie.ts';
import type { Highlight } from '../render/rope.ts';
import type { ScreenPoint, View } from '../render/view.ts';
import type { ShapePart } from '../shapes/shape.ts';
import type { RopeLine } from '../solver/layRopes.ts';
import type { Drag, DragState, Grip, Tying } from './tying.ts';

/** How far beside a rope it can still be taken, in pixels. */
const TOLERANCE = { mouse: 8, pen: 12, touch: 22 } as const;
/** Length of the loose end that can be taken, in centimetres. */
const END_LENGTH = 6;

export type DragMessage =
  | { readonly kind: 'idle' }
  | { readonly kind: 'moving'; readonly state: DragState }
  | { readonly kind: 'turning'; readonly hidden: boolean };

export interface DraggingOptions {
  readonly isMirrored: () => boolean;
  /** Whether the user chose to go under without holding Shift. */
  readonly isUnder: () => boolean;
  readonly onMessage: (message: DragMessage) => void;
}

interface Target {
  readonly grip: Grip;
  /** Place along the section, from 0 to 1. */
  readonly at: number;
  readonly point: Vec3;
}

interface ActiveDrag {
  readonly drag: Drag;
  readonly target: Target;
  readonly pointerId: number;
  pointer: ScreenPoint;
  /** From the pointer to the held place on screen, so taking a rope never moves it. */
  offset: ScreenPoint;
  /** The view is being rotated while the rope waits. */
  turning: boolean;
  spaceHeld: boolean;
  shiftHeld: boolean;
  /** The held place was turned out of sight. It waits until it is visible again. */
  hidden: boolean;
  frame: number;
  state: DragState;
}

/** Lets the user take ropes in the 3D view and drag them over the surface. */
export function connectDragging(
  view: View,
  tying: Tying,
  part: ShapePart,
  { isMirrored, isUnder, onMessage }: DraggingOptions,
): void {
  const { element } = view;
  let active: ActiveDrag | undefined;
  let hovered: string | undefined;

  const position = (event: PointerEvent): ScreenPoint => {
    const { left, top } = element.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };

  const heldPoint = ({ target }: ActiveDrag): Vec3 => locate(tying, target.grip, target.at);

  const move = (current: ActiveDrag) => {
    current.frame = 0;
    if (current.turning || current.hidden) return;
    const { eye, direction } = view.sightLine({
      x: current.pointer.x + current.offset.x,
      y: current.pointer.y + current.offset.y,
    });
    const under = current.shiftHeld || isUnder();
    current.state = current.drag.moveTo(part.lookAt(eye, direction), under);
    view.setHighlight(highlightOf(tying, current.target.grip, current.state));
    onMessage({ kind: 'moving', state: current.state });
  };

  /** Continues from where the rope is now on screen. */
  const resume = (current: ActiveDrag) => {
    const point = heldPoint(current);
    current.hidden = !view.isFacing(point);
    if (current.hidden) {
      onMessage({ kind: 'turning', hidden: true });
      return;
    }
    const at = view.toScreen(point);
    current.offset = { x: at.x - current.pointer.x, y: at.y - current.pointer.y };
    onMessage({ kind: 'moving', state: current.state });
  };

  const setTurning = (current: ActiveDrag, turning: boolean) => {
    if (current.turning === turning) return;
    if (turning && current.frame) {
      cancelAnimationFrame(current.frame);
      move(current);
    }
    current.turning = turning;
    if (turning) onMessage({ kind: 'turning', hidden: false });
    else resume(current);
  };

  const end = (keep: boolean) => {
    if (!active) return;
    const current = active;
    if (current.frame) {
      cancelAnimationFrame(current.frame);
      if (keep) move(current);
    }
    active = undefined;
    hovered = undefined;
    if (keep) current.drag.finish();
    else current.drag.cancel();
    view.setHighlight(null);
    element.style.cursor = '';
    if (element.hasPointerCapture(current.pointerId)) {
      element.releasePointerCapture(current.pointerId);
    }
    onMessage({ kind: 'idle' });
  };

  const onDown = (event: PointerEvent) => {
    if (active || event.button !== 0 || event.target !== element) return;
    const pointer = position(event);
    const target = pick(view, tying, pointer, event.pointerType);
    if (!target) return;
    // Keeps the camera from rotating with the same drag.
    event.stopPropagation();
    event.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    element.setPointerCapture(event.pointerId);
    const at = view.toScreen(target.point);
    active = {
      drag: tying.startDrag(target.grip, target.at, isMirrored()),
      target,
      pointerId: event.pointerId,
      pointer,
      offset: { x: at.x - pointer.x, y: at.y - pointer.y },
      turning: false,
      spaceHeld: false,
      shiftHeld: event.shiftKey,
      hidden: false,
      frame: 0,
      state: { taut: false, settled: true },
    };
    view.setHighlight(highlightOf(tying, target.grip, active.state));
    element.style.cursor = 'grabbing';
    onMessage({ kind: 'moving', state: active.state });
  };

  const onMove = (event: PointerEvent) => {
    if (!active) {
      if (event.buttons === 0) hover(position(event), event.pointerType);
      return;
    }
    const current = active;
    if (event.pointerId !== current.pointerId) return;
    // The browser reports no separate release while another button is still down.
    if ((event.buttons & 1) === 0) {
      end(true);
      return;
    }
    const pointer = position(event);
    // Holding the right button as well does the same as Space.
    setTurning(current, current.spaceHeld || (event.buttons & 2) !== 0);
    if (current.turning) {
      view.turn(pointer.x - current.pointer.x, pointer.y - current.pointer.y);
    }
    current.pointer = pointer;
    current.shiftHeld = event.shiftKey;
    schedule(current);
  };

  const schedule = (current: ActiveDrag) => {
    // Several moves can arrive between two frames. Only the last one matters.
    if (!current.turning && !current.hidden && !current.frame) {
      current.frame = requestAnimationFrame(() => move(current));
    }
  };

  const hover = (pointer: ScreenPoint, pointerType: string) => {
    const target = pick(view, tying, pointer, pointerType);
    const key = target && JSON.stringify(target.grip);
    if (key === hovered) return;
    hovered = key;
    view.setHighlight(target ? highlightOf(tying, target.grip) : null);
    element.style.cursor = target ? 'grab' : '';
  };

  const onKey = (event: KeyboardEvent) => {
    if (!active) return;
    if (event.code === 'Space') {
      event.preventDefault();
      if (event.repeat) return;
      active.spaceHeld = event.type === 'keydown';
      setTurning(active, active.spaceHeld);
    } else if (event.key === 'Shift') {
      active.shiftHeld = event.type === 'keydown';
      // Shows the change at once, without waiting for the mouse.
      schedule(active);
    } else if (event.key === 'Escape' && event.type === 'keydown') {
      end(false);
    }
  };

  // On the parent and early, so it runs before the camera controls.
  element.parentElement?.addEventListener('pointerdown', onDown, { capture: true });
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', (event) => {
    if (event.pointerId === active?.pointerId) end(true);
  });
  element.addEventListener('pointercancel', (event) => {
    if (event.pointerId === active?.pointerId) end(false);
  });
  element.addEventListener('pointerleave', () => {
    if (active || hovered === undefined) return;
    hovered = undefined;
    view.setHighlight(null);
  });
  element.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  // A key released in another window is never reported.
  window.addEventListener('blur', () => end(false));
}

interface GripLine {
  readonly grip: Grip;
  readonly line: RopeLine;
  readonly first: number;
  readonly last: number;
}

/** Every stretch of rope that can be taken. */
function gripLines(tying: Tying): GripLine[] {
  const { network, lines } = tying.scene;
  return network.sections.flatMap((section): GripLine[] => {
    const line = lines.find((l) => l.rope === section.rope);
    const own = line?.sections.find((s) => s.from === section.from && s.to === section.to);
    if (!line || !own) return [];
    const { first, last } = own;
    if (section.route) {
      const spacing = Math.min(1, network.ropes.get(section.rope)?.thickness ?? 1);
      const start = Math.max(first, last - Math.ceil(END_LENGTH / spacing));
      return [{ grip: { kind: 'end', rope: section.rope }, line, first: start, last }];
    }
    // Without slack a section cannot move, so it is not offered.
    if (section.slack <= 0) return [];
    const between = [section.from, section.to] as const;
    return [{ grip: { kind: 'section', rope: section.rope, between }, line, first, last }];
  });
}

/** Finds the rope under the pointer, or close beside it. */
function pick(
  view: View,
  tying: Tying,
  pointer: ScreenPoint,
  pointerType: string,
): Target | undefined {
  const tolerance = pointerType in TOLERANCE ? TOLERANCE[pointerType as 'mouse'] : TOLERANCE.mouse;
  let best: (Target & { distance: number }) | undefined;
  for (const { grip, line, first, last } of gripLines(tying)) {
    const rope = tying.scene.network.ropes.get(grip.rope);
    if (!rope) continue;
    for (let i = first; i <= last; i++) {
      const point = pointAt(line, i);
      if (!view.isFacing(point)) continue;
      const at = view.toScreen(point);
      const beside = view.toScreen(pointAt(line, i === first ? i + 1 : i - 1));
      const real = length3(point, pointAt(line, i === first ? i + 1 : i - 1));
      const pixels = Math.hypot(beside.x - at.x, beside.y - at.y) / real;
      const distance =
        Math.hypot(at.x - pointer.x, at.y - pointer.y) - (ropeWidth(rope) / 2) * pixels;
      if (distance > tolerance || (best && distance >= best.distance)) continue;
      // Knots stay where they are, so a section is always held between them.
      const along = Math.min(Math.max((i - first) / (last - first), 0.1), 0.9);
      const held = grip.kind === 'end' ? last : i;
      best = { grip, at: along, point: pointAt(line, held), distance };
    }
  }
  return best;
}

function highlightOf(tying: Tying, grip: Grip, state?: DragState): Highlight | null {
  const found = findGrip(tying, grip);
  const { first, last } = found ?? { first: 0, last: 0 };
  const taut = state?.taut ?? false;
  const under = state?.wrap?.under ?? false;
  return found && { rope: grip.rope, first, last, taut, under };
}

function locate(tying: Tying, grip: Grip, at: number): Vec3 {
  const found = findGrip(tying, grip);
  if (!found) throw new Error(`Rope "${grip.rope}" is no longer there`);
  const { line, first, last } = found;
  return pointAt(line, grip.kind === 'end' ? last : first + Math.round((last - first) * at));
}

function findGrip(tying: Tying, grip: Grip) {
  const key = JSON.stringify(grip);
  return gripLines(tying).find((entry) => JSON.stringify(entry.grip) === key) ?? null;
}

function pointAt({ points }: RopeLine, index: number): Vec3 {
  return {
    x: points[index * 3] as number,
    y: points[index * 3 + 1] as number,
    z: points[index * 3 + 2] as number,
  };
}

function length3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
