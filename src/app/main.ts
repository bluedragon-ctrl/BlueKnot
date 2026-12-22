import { createView } from '../render/view.ts';
import { createCylinder } from '../shapes/cylinder.ts';

const container = document.querySelector<HTMLElement>('#view');
const status = document.querySelector<HTMLElement>('#status');
if (!container || !status) throw new Error('index.html is missing #view or #status');

// Add ?renderer=webgl to the address to test the fallback.
const forceWebGL = new URLSearchParams(location.search).get('renderer') === 'webgl';

try {
  const view = await createView(container, createCylinder(15, 80), { forceWebGL });
  status.textContent = `Drag to rotate, scroll to zoom · ${view.backend}`;
} catch (error) {
  console.error(error);
  status.textContent = 'The 3D view could not start. This browser may not support WebGL 2.';
}
