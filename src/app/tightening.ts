import type { Tightening, TightenState, Tying } from './tying.ts';

/** Rope taken out per second while the button is held, in centimetres. */
const SPEED = 25;
/** A short click takes out this much, in centimetres. */
const CLICK = 2;
/** Longest time one picture counts for, in seconds, so a pause does not cause a jump. */
const LONGEST_FRAME = 0.05;

/** Tightens a rope while the button is held down. */
export function connectTightening(
  button: HTMLButtonElement,
  tying: Tying,
  rope: string,
  onState: (state: TightenState) => void,
): void {
  let active: { tightening: Tightening; held: boolean; amount: number; time: number } | undefined;

  const stop = () => {
    active?.tightening.finish();
    active = undefined;
  };

  const step = (time: number) => {
    if (!active) return;
    const seconds = Math.min(Math.max((time - active.time) / 1000, 0), LONGEST_FRAME);
    active.time = time;
    const state = active.tightening.advance(SPEED * seconds);
    active.amount = state.amount;
    onState(state);
    if (state.tight || (!active.held && active.amount >= CLICK)) stop();
    else requestAnimationFrame(step);
  };

  const press = () => {
    if (active) {
      active.held = true;
      return;
    }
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
  // Something else is being used now, which must not find an unfinished step.
  button.addEventListener('blur', stop);
  window.addEventListener('blur', stop);
}
