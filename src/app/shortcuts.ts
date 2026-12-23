import type { View } from '../render/view.ts';

export interface ShortcutsOptions {
  readonly view: View;
  /** The list of all shortcuts, shown over the page. */
  readonly list: HTMLElement;
  readonly mirror: HTMLInputElement;
  readonly pin: HTMLInputElement;
  readonly stop: HTMLInputElement;
  /** Switches at once, so it is clicked and not only checked. */
  readonly in3D: HTMLInputElement;
  readonly isReporting: () => boolean;
  /** A rope is held with the mouse. */
  readonly isHolding: () => boolean;
}

/**
 * Keys that flip a switch, move the view or show the list of shortcuts. Keys that work on a rope
 * are handled where the rope is: dragging.ts, tightening.ts and reporting.ts.
 */
export function connectShortcuts(options: ShortcutsOptions): void {
  const { view, list, mirror, pin, stop, in3D, isReporting, isHolding } = options;
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.target instanceof HTMLTextAreaElement) return;
    // Taken as typed, because its key differs between keyboard layouts.
    if (event.key === '?') {
      if (!isReporting()) list.togglePopover();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Also while reporting a problem, where the view can be turned too.
    if (event.code === 'KeyH' && !isHolding()) view.resetView();
    // The report panel opens instead of the list.
    if (event.code === 'KeyR') list.hidePopover();
    if (isReporting()) return;
    if (event.code === 'KeyM') mirror.checked = !mirror.checked;
    if (event.code === 'KeyO') stop.checked = !stop.checked;
    if (event.code === 'KeyP') pin.checked = !pin.checked;
    if (event.code === 'Digit3' && !isHolding()) in3D.click();
  });
}
