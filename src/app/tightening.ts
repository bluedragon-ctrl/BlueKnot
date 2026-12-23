import type { Tightening, TightenState, Tying } from './tying.ts';

/** Rope taken out per second while the button is held, in centimetres. */
const SPEED = 25;
/** A short click takes out this much, in centimetres. */
const CLICK = 2;
/** Longest time one picture counts for, in seconds, so a pause does not cause a jump. */
const LONGEST_FRAME = 0.05;

export interface TighteningOptions {
  /** The shortcut does nothing now, for example while a problem is being reported. */
  readonly isPaused: () => boolean;
  readonly onState: (state: TightenState) => void;
}

/** Tightens a rope while the button or the T key is held down. */
export function connectTightening(
  button: HTMLButtonElement,
  tying: Tying,
  rope: string,
  { isPaused, onState }: TighteningOptions,
): { readonly stop: () => void } {
  let active: { tightening: Tightening; held: boolean; amount: number; time: number } | undefined;

  const stop = () => {
    active?.tightening.finish();
    active = undefined;
  };

  const step = (time: number) => {
    if (!active) return;
    const seconds = Math.min(Math.max((time - active.time) / 1000, 0), LONGEST_FRAME);
    active.time = time;
    // After a click, the worker may not go on past what a click takes out.
    const most = active.held ? undefined : CLICK;
    const state = active.tightening.advance(SPEED * seconds, most);
    active.amount = state.amount;
    onState(state);
    const isEnough = !active.held && active.amount >= CLICK;
    if (state.ready && (state.tight || isEnough)) stop();
    else requestAnimationFrame(step);
  };

  const press = () => {
    if (active) {
      active.held = true;
      return;
    }
    // A rope held with the mouse must be let go first.
    if (tying.busy) return;
    const time = performance.now();
    active = { tightening: tying.startTightening(rope), held: true, amount: 0, time };
    requestAnimationFrame(step);
  };
  const release = () => {
    if (active) active.held = false;
  };

  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    // Keeps the release coming here when the pointer leaves the button.
    button.setPointerCapture(event.pointerId);
    press();
  });
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('contextmenu', (event) => event.preventDefault());
  const isPress = (event: KeyboardEvent) => event.code === 'Space' || event.key === 'Enter';
  button.addEventListener('keydown', (event) => {
    if (isPress(event) && !event.repeat) press();
  });
  button.addEventListener('keyup', (event) => {
    if (isPress(event)) release();
  });
  // The position of the key, so it is the same on every keyboard layout that has a T there.
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyT' || event.repeat || isPaused()) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    press();
  });
  window.addEventListener('keyup', (event) => {
    if (event.code === 'KeyT') release();
  });
  // Something else is being used now, which must not find an unfinished step.
  button.addEventListener('blur', stop);
  window.addEventListener('blur', stop);
  return { stop };
}
