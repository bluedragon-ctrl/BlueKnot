import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { at, cylinder, HITCH, HOOK, ON_TOP, OVERHAND, tighten, tyingWith } from './handTying.ts';
import { createReport, parseReport, replayDrag, replayReport } from './report.ts';
import type { Tying } from './tying.ts';

const details = {
  app: { version: '0', build: 'test', backend: 'none' },
  note: '',
  eye: { x: 0, y: 0, z: 100 },
  picture: '',
};
/** Through text, as in the saved file. */
const save = (tying: Tying) => parseReport(JSON.stringify(createReport(tying, details)));

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  it.each([
    ['hook', HOOK],
    ['hitch', HITCH],
    ['overhand knot', OVERHAND],
  ])('replays a tightened %s exactly', (_name, places) => {
    const tying = tyingWith(thickness, places);
    tighten(tying, 20);
    tighten(tying);
    const { stages, difference, sameCrossings } = replayReport(save(tying), cylinder);
    expect(stages.map((stage) => stage.step?.do)).toEqual([
      undefined,
      'wrap',
      'tighten',
      'tighten',
    ]);
    expect(difference).toBe(0);
    expect(sameCrossings).toBe(true);
  });

  it('finds nothing wrong before anything is tied', () => {
    const { stages } = replayReport(save(tyingWith(thickness, [])), cylinder);
    expect(stages[0]).toMatchObject({ overlaps: [], wrongOrder: [] });
  });
});

it('notices ropes that lie elsewhere than in the replay', () => {
  const report = save(tyingWith(1, HOOK));
  const ropes = report.ropes.map((r) => ({ ...r, points: r.points.map((x) => x + 0.1) }));
  expect(replayReport({ ...report, ropes }, cylinder).difference).toBeCloseTo(0.1 * Math.sqrt(3));
});

it('notices a crossing that changed sides', () => {
  const report = save(tyingWith(1, HOOK));
  const ropes = report.ropes.map((r) => ({
    ...r,
    crossings: r.crossings.map((c, i) => (i === 0 ? { ...c, under: !c.under } : c)),
  }));
  expect(replayReport(report, cylinder).sameCrossings).toBe(true);
  expect(replayReport({ ...report, ropes }, cylinder).sameCrossings).toBe(false);
});

it('repeats the last drag, also when it was cancelled', () => {
  const tying = tyingWith(1, ON_TOP);
  const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
  for (let i = 1; i <= 10; i++) drag.moveTo(at(0.2 + i * 0.01, 0.5), i > 5);
  const seen = tying.scene.lines.map((line) => [...line.points]);
  drag.cancel();
  const { lastDrag, tie } = save(tying);
  expect(lastDrag).toMatchObject({ kept: false, tie });
  expect(lastDrag?.moves.map((move) => move.under)).toEqual([
    ...Array(5).fill(false),
    ...Array(5).fill(true),
  ]);
  if (!lastDrag) return;
  let last: number[][] = [];
  const moments = replayDrag(lastDrag, cylinder, ({ lines }) => {
    last = lines.map((line) => [...line.points]);
  });
  expect(moments.at(-1)?.move).toBe(10);
  expect(last).toEqual(seen);
});

it('forgets the last drag on reset, and is busy only during one', () => {
  const tying = tyingWith(1, HOOK);
  expect(tying.lastDrag).toBeDefined();
  expect(tying.busy).toBe(false);
  const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
  expect(tying.busy).toBe(true);
  drag.finish();
  const tightening = tying.startTightening('P');
  expect(tying.busy).toBe(true);
  tightening.finish();
  expect(tying.busy).toBe(false);
  tying.reset();
  expect(tying.lastDrag).toBeUndefined();
});

it('refuses other files', () => {
  expect(() => parseReport('{}')).toThrow('not a BlueKnot report');
  expect(() => parseReport('null')).toThrow('not a BlueKnot report');
  expect(() => parseReport('{"format":"blueknot-report","version":2}')).toThrow('version 2');
});
