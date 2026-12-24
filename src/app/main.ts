import { version } from '../../package.json';
import { startingTie } from '../model/startingTie.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { createView, type View } from '../render/view.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { connectSlider } from '../ui/slider.ts';
import { calculateBeside } from './calculator.ts';
import { connectCleaning } from './cleaning.ts';
import { connectDragging, type DragMessage } from './dragging.ts';
import { connectPinsAndLocks } from './pinsAndLocks.ts';
import { connectReporting } from './reporting.ts';
import { connectShortcuts } from './shortcuts.ts';
import { connectTightening } from './tightening.ts';
import { createTying, type TightenState } from './tying.ts';

const container = document.querySelector<HTMLElement>('#view');
const status = document.querySelector<HTMLElement>('#status');
const versionLabel = document.querySelector<HTMLElement>('#version');
const mirror = document.querySelector<HTMLInputElement>('#mirror');
const stop = document.querySelector<HTMLInputElement>('#stop');
const pin = document.querySelector<HTMLInputElement>('#pin');
const singleBlue = document.querySelector<HTMLInputElement>('#single-blue');
const singleRed = document.querySelector<HTMLInputElement>('#single-red');
const tighten = document.querySelector<HTMLButtonElement>('#tighten');
const clean = document.querySelector<HTMLButtonElement>('#clean');
const reset = document.querySelector<HTMLButtonElement>('#reset');
const shortcuts = document.querySelector<HTMLElement>('#shortcuts');
if (
  !container ||
  !status ||
  !versionLabel ||
  !mirror ||
  !stop ||
  !pin ||
  !singleBlue ||
  !singleRed ||
  !tighten ||
  !clean ||
  !reset ||
  !shortcuts
) {
  throw new Error('index.html is missing one of its elements');
}

// Set first, so it is visible even when the 3D view fails to start.
versionLabel.textContent = `v${version} · ${__BUILD__}`;

// Add ?renderer=webgl to the address to test the fallback.
const forceWebGL = new URLSearchParams(location.search).get('renderer') === 'webgl';

const PASSING = {
  over: 'Going over, hold Shift for under',
  under: 'Going under',
  stop: 'Stopping at ropes',
} as const;

/** Says what to do now. Shown together with the graphics system in use. */
function describeDrag(message: DragMessage, isPinning: boolean): string {
  if (message.kind === 'idle') {
    if (isPinning)
      return 'Check a knot to lock it, click or drag along the red rope to pin it, or drag elsewhere to rotate';
    return 'Drag the yellow end to wrap, any other place on a rope to pull, or elsewhere to rotate';
  }
  if (message.kind === 'turning') {
    return message.hidden
      ? 'The held rope is out of sight. Hold Space again and turn it back into view'
      : 'Move to rotate the view, release Space to continue';
  }
  const { taut, settled, wrap, part, pin, locked } = message.state;
  if (locked) return 'This knot is locked. Unlock it with Pins and locks, or P';
  const parts = [
    wrap && `${wrap.turns.toFixed(1)} turns, ${Math.round(wrap.left)} cm of rope left`,
    wrap?.blocked && 'No room under a knot, going over',
    wrap?.pulling && 'Pulling the blue ropes open',
    wrap &&
      !wrap.blocked &&
      !wrap.pulling &&
      (wrap.under ? 'Going under' : 'Going over, hold Shift for under'),
    part && `${Math.round(part.left)} cm of rope left`,
    part?.blocked && 'No room under a knot, going over',
    part && !part.blocked && !part.stopped && PASSING[part.meeting],
    part?.stopped && 'Something is in the way',
    pin && `Pinning ${Math.round(pin.length)} cm`,
    taut && 'Taut: no more rope',
    !settled && 'The ropes did not come to rest',
    'Hold Space to rotate, Esc to cancel',
  ];
  return parts.filter(Boolean).join(' · ');
}

function describeTightening({ amount, turns, left, tight, ready }: TightenState): string {
  if (!ready) return 'The ropes make room for each other';
  const parts = [
    `${amount.toFixed(1)} cm tightened`,
    `${turns.toFixed(1)} turns, ${Math.round(left)} cm of rope left`,
    tight && 'Tight: nothing more to take out',
  ];
  return parts.filter(Boolean).join(' · ');
}

try {
  const cylinder = createCylinder(startingTie.shape.radius, startingTie.shape.height);
  let view: View | undefined;
  /** Shown while ropes are worked out beside the drawing, which can take seconds. */
  let showWork = (_isWorking: boolean) => {};
  const calculator = calculateBeside(startingTie.shape, (message) => {
    console.error(message);
    status.textContent = 'Working out the ropes failed. Reload the page to continue.';
  });
  const tying = createTying(
    cylinder,
    ROPE_THICKNESS.min,
    ({ network, lines }) => view?.setRopes(network, lines),
    [],
    undefined,
    { calculator, onWork: (isWorking) => showWork(isWorking) },
  );
  const { network, lines } = tying.scene;
  const created = await createView(
    container,
    { cylinder, network, ropes: lines },
    {
      forceWebGL,
      onStopped: () => {
        status.textContent = 'The graphics system stopped. Reload the page to continue.';
      },
    },
  );
  view = created;
  const showMessage = (message: DragMessage) => {
    status.textContent = `${describeDrag(message, pin.checked)} · ${created.backend}`;
  };
  showWork = (isWorking) => {
    if (isWorking) status.textContent = `Working out the ropes · ${created.backend}`;
    else showMessage({ kind: 'idle' });
  };
  const reporting = connectReporting(created, tying, cylinder, {
    app: { version, build: __BUILD__, backend: created.backend },
    onMessage: (text) => {
      status.textContent = `${text} · ${created.backend}`;
    },
    onClose: () => showMessage({ kind: 'idle' }),
  });
  const dragging = connectDragging(created, tying, cylinder, {
    isMirrored: () => mirror.checked,
    isStopping: () => stop.checked,
    isPinning: () => pin.checked,
    // While tightening, a drag rotates the view.
    isPaused: () => reporting.isOpen || tying.busy,
    onMessage: showMessage,
  });
  const tightening = connectTightening(tighten, tying, 'P', {
    isPaused: () => reporting.isOpen,
    onState: (state) => {
      status.textContent = `${describeTightening(state)} · ${created.backend}`;
    },
  });
  connectCleaning(clean, tying, 'P', {
    isPaused: () => reporting.isOpen,
    onMessage: (text) => {
      status.textContent = `${text} · ${created.backend}`;
    },
  });
  connectPinsAndLocks(created, tying, cylinder, {
    rope: 'P',
    toggle: pin,
    isPaused: () => reporting.isOpen,
    onChange: () => {
      if (!tying.busy) showMessage({ kind: 'idle' });
    },
  });
  tighten.disabled = false;
  clean.disabled = false;
  mirror.disabled = false;
  stop.disabled = false;
  pin.disabled = false;
  connectShortcuts({
    view: created,
    list: shortcuts,
    mirror,
    pin,
    stop,
    isReporting: () => reporting.isOpen,
    isHolding: () => dragging.isHolding,
  });
  const chooseStrands = () => {
    tightening.stop();
    tying.setStrands({ fixed: singleBlue.checked ? 1 : 2, loose: singleRed.checked ? 1 : 2 });
  };
  singleBlue.addEventListener('change', chooseStrands);
  singleRed.addEventListener('change', chooseStrands);
  // Browsers may restore an earlier choice after a reload.
  if (singleBlue.checked || singleRed.checked) chooseStrands();
  singleBlue.disabled = false;
  singleRed.disabled = false;
  reset.addEventListener('click', () => {
    tightening.stop();
    singleBlue.checked = false;
    singleRed.checked = false;
    tying.reset();
  });
  reset.disabled = false;
  const range = { min: ROPE_THICKNESS.min * 10, max: ROPE_THICKNESS.max * 10 };
  connectSlider('#thickness', range, (millimetres) => {
    tightening.stop();
    tying.setThickness(millimetres / 10);
  });
  showMessage({ kind: 'idle' });
} catch (error) {
  console.error(error);
  status.textContent = 'The 3D view could not start. This browser may not support WebGL 2.';
}
