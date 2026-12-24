/**
 * Tidies a loose rope as it lies: rounds bends that are too sharp, and moves strands apart that are
 * inside each other. No slack is taken out.
 *
 * Every strand keeps to the line where it starts. It leaves that only where other strands push it,
 * or where its bends open. So rope that is tidy already hardly moves.
 */
import { type LiftInput, type Lowered, liftRopes, lowerRopes } from './lift3d.ts';
import { Ropes } from './ropes3d.ts';

/** Furthest a point moves in one round, in centimetres. */
const FURTHEST = 0.2;
/**
 * Once strands have their full thickness, they take smaller and smaller steps. Those that push each
 * other while they keep to their lines would go on trembling otherwise.
 */
const SLOWER = 0.98;
/** They rest when their steps are this small, in centimetres. */
const STILL = 0.002;
/** Nothing pulls a tight knot together here, so stiff rope would make it spring open. */
const SOFT = { stiffness: 0.1 };
/** Stiffer rope finds its way out of a tangle better. It moves more. */
const STIFF = { stiffness: 1 };

/** It always takes as many rounds, so repeating it gives exactly the same ropes. */
export function cleanUp(input: LiftInput, isStiff = false): Lowered {
  const lifted = liftRopes(input, { keeps: true });
  const ropes = new Ropes(lifted.strands, input.part, isStiff ? STIFF : SOFT);
  while (!ropes.grown) ropes.round(FURTHEST);
  for (let most = FURTHEST; most > STILL; most *= SLOWER) ropes.round(most);
  const states = lifted.strands.map((_, i) => ({
    points: ropes.points(i),
    stays: ropes.staying(i),
  }));
  return lowerRopes(input, lifted, states, true);
}
