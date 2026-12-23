import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateBeside } from './calculator.ts';
import type { WorkerReply, WorkerRequest } from './ropeWorker.ts';

/** Stands for the Web Worker: remembers what it is asked, and answers when told to. */
class StandIn {
  static latest: StandIn;
  readonly asked: WorkerRequest[] = [];
  onmessage: ((event: { data: WorkerReply }) => void) | undefined;
  onerror: unknown;
  constructor() {
    StandIn.latest = this;
  }
  postMessage(request: WorkerRequest) {
    this.asked.push(request);
  }
  terminate() {}
  get pulls() {
    return this.asked.flatMap((r) => (r.kind === 'pull' ? [r.amount] : []));
  }
  answer(amount: number, tight = false) {
    const state = { rounds: 1, amount, tight, ready: true };
    this.onmessage?.({ data: { kind: 'pulled', id: 1, state, strands: [] } });
  }
}

beforeEach(() => vi.stubGlobal('Worker', StandIn));
afterEach(() => vi.unstubAllGlobals());

const start = () => {
  const calculator = calculateBeside({ kind: 'cylinder', radius: 15, height: 80 }, () => {});
  const pulling = calculator.startPull([]);
  return { pulling, worker: StandIn.latest };
};

describe('tightening in the worker', () => {
  it('goes on at once while it has not taken out what was asked', () => {
    const { pulling, worker } = start();
    pulling.advance(2);
    expect(worker.pulls).toEqual([2]);
    // Its time ran out first. It does not wait for the next picture.
    worker.answer(0.5);
    expect(worker.pulls).toEqual([2, 2]);
  });

  it('adds what was asked for meanwhile', () => {
    const { pulling, worker } = start();
    pulling.advance(2);
    pulling.advance(1);
    worker.answer(2);
    expect(worker.pulls).toEqual([2, 3]);
  });

  it('waits once it has done all that was asked', () => {
    const { pulling, worker } = start();
    pulling.advance(2);
    worker.answer(2.1);
    expect(worker.pulls).toEqual([2]);
    expect(pulling.advance(1)?.state.amount).toBe(2.1);
    expect(worker.pulls).toEqual([2, 3.1]);
  });

  it('never asks for more than the most, however many pictures pass', () => {
    const { pulling, worker } = start();
    // A click: two centimetres at most. The worker is slow, and pictures go by.
    pulling.advance(1.25, 2);
    pulling.advance(1.25, 2);
    pulling.advance(1.25, 2);
    worker.answer(1.25);
    expect(worker.pulls).toEqual([1.25, 2]);
    pulling.advance(1.25, 2);
    worker.answer(2);
    pulling.advance(1.25, 2);
    expect(worker.pulls.filter((amount) => amount > 2)).toEqual([]);
  });

  it('asks for nothing more once the rope is tight, or when stopped', () => {
    const tight = start();
    tight.pulling.advance(2);
    tight.worker.answer(0.5, true);
    tight.pulling.advance(1);
    expect(tight.worker.pulls).toEqual([2]);

    const stopped = start();
    stopped.pulling.advance(2);
    stopped.pulling.stop();
    stopped.worker.answer(0.5);
    expect(stopped.worker.pulls).toEqual([2]);
  });
});
