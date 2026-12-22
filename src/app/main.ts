import { version } from '../../package.json';
import { buildNetwork } from '../model/network.ts';
import { createStartingTie, startingTie } from '../model/startingTie.ts';
import { ROPE_THICKNESS, type Tie } from '../model/tie.ts';
import { createView } from '../render/view.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { layRopes } from '../solver/layRopes.ts';
import { connectSlider } from '../ui/slider.ts';

const container = document.querySelector<HTMLElement>('#view');
const status = document.querySelector<HTMLElement>('#status');
const versionLabel = document.querySelector<HTMLElement>('#version');
if (!container || !status || !versionLabel) {
  throw new Error('index.html is missing #view, #status or #version');
}

// Set first, so it is visible even when the 3D view fails to start.
versionLabel.textContent = `v${version} · ${__BUILD__}`;

// Add ?renderer=webgl to the address to test the fallback.
const forceWebGL = new URLSearchParams(location.search).get('renderer') === 'webgl';

try {
  const cylinder = createCylinder(startingTie.shape.radius, startingTie.shape.height);
  const prepare = (tie: Tie) => {
    const network = buildNetwork(tie);
    return { network, ropes: layRopes(network, cylinder) };
  };
  const view = await createView(
    container,
    { cylinder, ...prepare(startingTie) },
    {
      forceWebGL,
      onStopped: () => {
        status.textContent = 'The graphics system stopped. Reload the page to continue.';
      },
    },
  );
  const range = { min: ROPE_THICKNESS.min * 10, max: ROPE_THICKNESS.max * 10 };
  connectSlider('#thickness', range, (millimetres) => {
    const { network, ropes } = prepare(createStartingTie(millimetres / 10));
    view.setRopes(network, ropes);
  });
  status.textContent = `Drag to rotate, scroll to zoom · ${view.backend}`;
} catch (error) {
  console.error(error);
  status.textContent = 'The 3D view could not start. This browser may not support WebGL 2.';
}
