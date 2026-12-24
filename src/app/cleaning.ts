/** Judges what cleaning up did to the ropes, and connects its button. */
import type { ShapePart } from '../shapes/shape.ts';
import { howTied } from './knotIdentity.ts';
import { howRopesAreTied, isRed, isSame } from './strandIdentity.ts';
import { deepest, sharpest, strandsOnScreen } from './strandLooks.ts';
import type { Scene, Tying } from './tying.ts';

/** How ropes look on screen. */
export interface Looks {
  /** How deep strands are inside each other, in parts of a thickness. */
  readonly deep: number;
  /** The smallest radius of a bend of the loose rope, in thicknesses. */
  readonly bend: number;
}

export type CleaningResult =
  /** Nothing needed it, so nothing changed. */
  | { readonly kind: 'tidy' }
  /** Everything is tidy now, or only some of it. */
  | { readonly kind: 'cleaned' | 'partly'; readonly before: Looks; readonly after: Looks }
  /** It would not have helped, so nothing changed. */
  | { readonly kind: 'stuck' }
  /** It would have changed the knot, so nothing changed. */
  | { readonly kind: 'refused' };

/** Strands less deep inside each other do not show. Tight knots have a few such places. */
const DEEP = 0.08;
/** Rope bent more sharply looks pinched. It cuts into itself below 0.5. */
const SHARP = 0.6;

export function looksOf(scene: Scene, part: ShapePart): Looks {
  const strands = strandsOnScreen(scene, part);
  return { deep: deepest(strands), bend: sharpest(strands.filter(isRed)) };
}

export const isTidy = ({ deep, bend }: Looks) => deep < DEEP && bend > SHARP;

/** Neither may get worse, unless it still looks right. */
export const isBetter = (now: Looks, before: Looks) =>
  isTidy(now) ||
  (now.deep <= Math.max(before.deep, DEEP) &&
    now.bend >= Math.min(before.bend, SHARP) &&
    (now.deep < before.deep - 0.01 || now.bend > before.bend + 0.01));

/**
 * Cleaned rope is known by where it lies. Before that, it may only be known by the user's choices of
 * over and under, as drawn rope can lie in others.
 */
export function isSameKnot(before: Scene, now: Scene, part: ShapePart): boolean {
  const tied = howRopesAreTied(now, part);
  if (isSame(tied, howRopesAreTied(before, part))) return true;
  const { own, around } = howTied(before, part);
  return tied.around === around && tied.own.every((value) => value === own);
}

/** What to tell the user. */
export function describeCleaning(result: CleaningResult): string {
  if (result.kind === 'tidy') return 'Nothing needed cleaning up';
  if (result.kind === 'stuck') {
    return 'Could not clean this up. Pinned and locked rope stays as it is';
  }
  if (result.kind === 'refused') return 'Could not clean this up without changing the knot';
  const { before, after } = result;
  const parts = [
    before.deep >= DEEP && after.deep < before.deep && 'moved strands apart',
    before.bend <= SHARP && after.bend > before.bend && 'rounded sharp bends',
  ].filter(Boolean);
  const done = `Cleaned up: ${parts.join(' and ') || 'smoothed the rope'}`;
  return result.kind === 'cleaned'
    ? done
    : `${done}. Some places could not be cleaned. Pinned and locked rope stays as it is`;
}

export interface CleaningOptions {
  /** The shortcut does nothing now, for example while a problem is being reported. */
  readonly isPaused: () => boolean;
  readonly onMessage: (text: string) => void;
}

/** Cleans up a rope when the button or the C key is pressed. */
export function connectCleaning(
  button: HTMLButtonElement,
  tying: Tying,
  rope: string,
  { isPaused, onMessage }: CleaningOptions,
): void {
  const clean = () => {
    // A rope held with the mouse must be let go first.
    if (isPaused() || tying.busy) return;
    tying.cleanUp(rope, (result) => onMessage(describeCleaning(result)));
  };
  button.addEventListener('click', clean);
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyC' || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    clean();
  });
}
