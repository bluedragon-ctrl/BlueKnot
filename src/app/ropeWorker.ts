/** Works out ropes beside the drawing. See `calculator.ts` for the other side. */

import type { Tie } from '../model/tie.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import type { LooseCache } from '../solver/looseRopes.ts';
import type { StrandInput } from '../solver/ropes3d.ts';
import { createPull3D, type Pull3D } from '../solver/tighten3d.ts';
import type { KnownResults, Pulled } from './calculator.ts';
import { solveTie } from './tying.ts';

export type WorkerRequest =
  | {
      readonly kind: 'take';
      readonly shape: Tie['shape'];
      readonly strands: readonly StrandInput[];
    }
  | {
      readonly kind: 'pull';
      readonly id: number;
      readonly amount: number;
      /** Longest time to work before showing how far it is, in milliseconds. */
      readonly budget: number;
    }
  | { readonly kind: 'solve'; readonly tie: Tie; readonly known: KnownResults };

export type WorkerReply =
  | ({ readonly kind: 'pulled'; readonly id: number } & Pulled)
  | { readonly kind: 'solved'; readonly results: KnownResults };

const reply = (message: WorkerReply) => postMessage(message);
const partOf = (shape: Tie['shape']) => createCylinder(shape.radius, shape.height);
let pull: Pull3D | undefined;

addEventListener('message', ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.kind === 'take') {
    pull = createPull3D(data.strands, partOf(data.shape));
  } else if (data.kind === 'pull' && pull) {
    const until = performance.now() + data.budget;
    pull.pull({ amount: data.amount }, () => performance.now() > until);
    reply({ kind: 'pulled', id: data.id, state: pull.state, strands: pull.strands() });
  } else if (data.kind === 'solve') {
    const cache: LooseCache = new Map(data.known);
    solveTie(data.tie, partOf(data.tie.shape), cache);
    reply({ kind: 'solved', results: [...cache] });
  }
});
