import type { Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import type { View } from '../render/view.ts';
import type { ShapePart } from '../shapes/shape.ts';
import type { KnotMark } from '../solver/findKnots.ts';
import { pointOfPlace } from '../solver/layRopes.ts';
import { looseRope } from '../solver/looseRopes.ts';
import { placeAt } from '../solver/places.ts';
import type { Tying } from './tying.ts';

/** A check is never further beside the middle of its knot than this, in centimetres. */
const FURTHEST = 6;
/** Room between a knot and its check, in pixels. */
const GAP = 16;
/** Checks closer to each other than this are moved apart, in pixels. */
const APART = 30;

export interface PinsAndLocksOptions {
  readonly rope: string;
  readonly toggle: HTMLInputElement;
  /** Nothing can be locked now, as while reporting a problem. */
  readonly isPaused: () => boolean;
  /** The mode was switched on or off, or a knot was locked or unlocked. */
  readonly onChange: () => void;
}

/**
 * The mode for pinning rope and locking knots. Shows that it is on, and a check beside each knot of
 * the loose rope. Pinning itself is in dragging.ts.
 */
export function connectPinsAndLocks(
  view: View,
  tying: Tying,
  part: ShapePart,
  { rope, toggle, isPaused, onChange }: PinsAndLocksOptions,
): { readonly isOn: boolean } {
  const panel = find('#pin-mode');
  const marks = find('#knot-marks');
  const done = find('#pin-done');
  const checks: { readonly knot: KnotMark; readonly button: HTMLButtonElement }[] = [];
  /** The ropes that the checks belong to. */
  let shown: Network | undefined;
  const isOn = () => toggle.checked && !isPaused();

  const light = (knot: KnotMark | undefined) => {
    const line = tying.scene.lines.find((l) => l.rope === rope);
    if (!knot || !line) {
      view.setKnot(null);
      return;
    }
    const { route } = looseRope(tying.scene.network, rope);
    const pointAt = (length: number) => pointOfPlace(line, placeAt(part, route, length));
    const stretches = knot.stretches.map(({ from, to }) => ({
      first: pointAt(from),
      last: Math.max(pointAt(to), pointAt(from) + 1),
    }));
    view.setKnot({ rope, stretches });
  };

  const createCheck = (knot: KnotMark) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'checkbox');
    button.setAttribute('aria-checked', String(knot.lock !== undefined));
    const action = knot.lock ? 'Unlock this knot' : 'Lock this knot';
    button.setAttribute('aria-label', action);
    button.title = action;
    button.addEventListener('pointerenter', () => light(knot));
    button.addEventListener('pointerleave', () => light(undefined));
    button.addEventListener('focus', () => light(knot));
    button.addEventListener('blur', () => light(undefined));
    button.addEventListener('click', () => {
      if (tying.busy) return;
      light(undefined);
      tying.toggleLock(rope, knot);
      onChange();
    });
    marks.append(button);
    return { knot, button };
  };

  const clear = () => {
    if (checks.length > 0) light(undefined);
    checks.length = 0;
    marks.replaceChildren();
    shown = undefined;
  };

  /** Keeps the checks beside their knots while the view turns. */
  const place = () => {
    const taken: { x: number; y: number }[] = [];
    for (const { knot, button } of checks) {
      const { at, size } = knot;
      button.hidden = !view.isFacing(at);
      if (button.hidden) continue;
      const middle = view.toScreen(at);
      const above: Vec3 = { ...at, y: at.y + 1 };
      const pixels = Math.abs(view.toScreen(above).y - middle.y);
      const x = middle.x + Math.min(size, FURTHEST) * pixels + GAP;
      let y = middle.y;
      while (taken.some((t) => Math.hypot(t.x - x, t.y - y) < APART)) y += APART;
      taken.push({ x, y });
      button.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  };

  const update = () => {
    const on = isOn();
    if (panel.hidden === on) {
      panel.hidden = !on;
      document.body.classList.toggle('pinning', on);
    }
    // Knots change all the time while rope moves.
    if (!on || tying.busy) {
      if (shown) clear();
    } else {
      if (shown !== tying.scene.network) {
        clear();
        shown = tying.scene.network;
        checks.push(...tying.knots(rope).map(createCheck));
      }
      place();
    }
    requestAnimationFrame(update);
  };

  toggle.addEventListener('change', onChange);
  done.addEventListener('click', () => {
    toggle.checked = false;
    onChange();
  });
  update();
  return {
    get isOn() {
      return isOn();
    },
  };
}

function find(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`index.html is missing ${selector}`);
  return element;
}
