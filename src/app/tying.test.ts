import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { createTying, type DragState, type Grip, type Scene } from './tying.ts';

const cylinder = createCylinder(15, 80);
const section: Grip = { kind: 'section', rope: 'L', between: ['k1', 'k2'] };
const end: Grip = { kind: 'end', rope: 'P' };
const at = (u: number, v: number): SurfacePosition => ({ part: 'body', u: u - Math.floor(u), v });

/** Largest distance any point moved, in centimetres. */
function jump(before: Scene, after: Scene): number {
  return Math.max(
    ...before.lines.flatMap(({ points }, line) =>
      Array.from(points, (value, i) =>
        Math.abs(value - (after.lines[line]?.points[i] ?? Number.NaN)),
      ),
    ),
  );
}

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const start = () => createTying(cylinder, thickness, () => {});

  it.each([false, true])('does not jump when a pull is released, mirrored: %s', (mirror) => {
    const tying = start();
    const drag = tying.startDrag(section, 0.4, mirror);
    let state: DragState | undefined;
    for (let i = 1; i <= 30; i++) state = drag.moveTo(at(-0.001 * i, 0.65));
    expect(state).toMatchObject({ settled: true, taut: false });
    const shown = tying.scene;
    drag.finish();
    expect(jump(shown, tying.scene)).toBeLessThan(0.01);
    expect(tying.scene.network.pulls).toHaveLength(mirror ? 2 : 1);
  });

  it('does not jump when released while taut', () => {
    const tying = start();
    const drag = tying.startDrag(section, 0.5, false);
    let state: DragState | undefined;
    for (let i = 1; i <= 40; i++) state = drag.moveTo(at(-0.005 * i, 0.625));
    expect(state).toMatchObject({ settled: true, taut: true });
    const shown = tying.scene;
    drag.finish();
    expect(jump(shown, tying.scene)).toBeLessThan(0.01);
  });

  it.each([
    ['the same way', -0.07, -0.05],
    ['into each other', 0.07, -0.07],
  ])('does not jump when both ropes are pulled %s', (_name, left, right) => {
    const tying = start();
    for (const [rope, to] of [
      ['L', left],
      ['R', right],
    ] as const) {
      const drag = tying.startDrag({ ...section, rope }, 0.5, false);
      for (let i = 1; i <= 10; i++) drag.moveTo(at((to * i) / 10, 0.625));
      const shown = tying.scene;
      drag.finish();
      expect(jump(shown, tying.scene)).toBeLessThan(0.01);
    }
  });

  it('wraps in several drags and does not jump at all', () => {
    const tying = start();
    let turns = 0;
    for (let part = 0; part < 3; part++) {
      const drag = tying.startDrag(end, 1, false);
      let state: DragState | undefined;
      for (let i = 0; i < 50; i++) {
        turns += 0.02;
        state = drag.moveTo(at(0.1 + turns, 0.84 - 0.15 * turns));
      }
      expect(state?.wrap?.turns).toBeCloseTo(turns, 6);
      const shown = tying.scene;
      drag.finish();
      expect(jump(shown, tying.scene)).toBe(0);
    }
  });

  it('goes back to the state before a cancelled drag', () => {
    const tying = start();
    const before = tying.scene;
    for (const grip of [section, end]) {
      const drag = tying.startDrag(grip, 0.5, false);
      drag.moveTo(at(0.9, 0.6));
      expect(jump(before, tying.scene)).not.toBe(0);
      drag.cancel();
      expect(tying.scene.lines).toEqual(before.lines);
    }
  });
});

it('keeps pulls and wraps when the thickness changes, until reset', () => {
  const tying = createTying(cylinder, 0.6, () => {});
  const first = tying.scene;
  for (const grip of [section, end]) {
    const drag = tying.startDrag(grip, 0.5, false);
    drag.moveTo(at(0.95, 0.62));
    drag.finish();
  }
  const { pulls, sections } = tying.scene.network;
  tying.setThickness(1.6);
  expect(tying.scene.network.pulls).toEqual(pulls);
  expect(tying.scene.network.sections).toEqual(sections);
  tying.setThickness(0.6);
  tying.reset();
  expect(tying.scene.lines).toEqual(first.lines);
});
