import type { Tie } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import type { LooseRope } from '../solver/looseRopes.ts';
import type { StrandInput } from '../solver/ropes3d.ts';
import { createPull3D, type PullState, type StrandState } from '../solver/tighten3d.ts';
import type { WorkerReply, WorkerRequest } from './ropeWorker.ts';

/** Where strands are after some rounds of pulling. */
export interface Pulled {
  readonly state: PullState;
  readonly strands: readonly StrandState[];
}

export interface Pulling {
  /**
   * Asks for `more` rope, in centimetres, and returns the newest result there is, if any. In all,
   * no more than `most` is asked for.
   */
  advance(more: number, most?: number): Pulled | undefined;
  stop(): void;
}

/** Results of changes to loose ropes, each with its key. See `looseRopes.ts`. */
export type KnownResults = readonly (readonly [string, LooseRope])[];

/** Does the work that would hold up the picture. */
export interface Calculator {
  startPull(strands: readonly StrandInput[]): Pulling;
  /**
   * Works out all loose ropes of a tie, and hands over the results to remember. `known` are those
   * that are there already. Returns a function
   * that stops it. Without this, it is quick enough or nobody is waiting.
   */
  readonly solve?: (
    tie: Tie,
    known: KnownResults,
    onDone: (results: KnownResults) => void,
  ) => () => void;
}

/** The worker goes on for as long as one picture takes, within these limits, in milliseconds. */
const BUDGET = { min: 12, max: 250 };
/** Rounds in one go, when working beside the drawing is not possible. */
const ROUNDS = 12;

/** Everything in the same thread, for tests and tools. `most` rounds are done for each picture. */
export const calculateHere = (part: ShapePart, most = ROUNDS): Calculator => ({
  startPull(strands) {
    const pull = createPull3D(strands, part);
    return {
      advance(more, limit = Number.POSITIVE_INFINITY) {
        let rounds = 0;
        const amount = Math.min(limit, pull.state.amount + more);
        pull.pull({ amount }, () => ++rounds >= most);
        return { state: pull.state, strands: pull.strands() };
      },
      stop() {},
    };
  },
});

/** In a Web Worker, so that the picture never waits. `onError` is told when it breaks down. */
export function calculateBeside(
  shape: Tie['shape'],
  onError: (message: string) => void,
): Calculator {
  let pulls = 0;
  let worker: Worker | undefined;
  let receive: ((reply: WorkerReply) => void) | undefined;
  const ask = (request: WorkerRequest) => {
    if (!worker) {
      worker = new Worker(new URL('./ropeWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => receive?.(data);
      worker.onerror = (event) => onError(event.message);
    }
    worker.postMessage(request);
  };
  /** What it is working on is no longer needed. The next request starts a new one. */
  const drop = () => {
    worker?.terminate();
    worker = undefined;
    receive = undefined;
  };
  return {
    startPull(strands) {
      const id = ++pulls;
      let last: Pulled | undefined;
      /** The amount it was asked for, while it works on that. */
      let working: number | undefined;
      let wanted = 0;
      let before = performance.now();
      let budget = BUDGET.min;
      let most = Number.POSITIVE_INFINITY;
      const pullTo = (amount: number) => {
        working = amount;
        wanted = 0;
        ask({ kind: 'pull', id, amount, budget });
      };
      receive = (reply) => {
        // An answer can still be on its way when the next pull starts.
        if (reply.kind !== 'pulled' || reply.id !== id) return;
        const asked = working as number;
        working = undefined;
        last = reply;
        const { amount, tight } = reply.state;
        const next = Math.min(most, Math.max(asked, amount + wanted));
        // Waiting for the next picture would leave the worker idle for about half of the time.
        if (!tight && amount < next) pullTo(next);
      };
      ask({ kind: 'take', shape, strands });
      return {
        advance(more, limit = Number.POSITIVE_INFINITY) {
          most = limit;
          wanted += more;
          // Asked once for each picture, so this is how long a picture takes.
          const now = performance.now();
          budget = Math.min(Math.max(now - before, BUDGET.min), BUDGET.max);
          before = now;
          if (working === undefined && !last?.state.tight) {
            pullTo(Math.min(most, (last?.state.amount ?? 0) + wanted));
          }
          return last;
        },
        stop() {
          receive = undefined;
        },
      };
    },
    solve(tie, known, onDone) {
      receive = (reply) => {
        if (reply.kind !== 'solved') return;
        receive = undefined;
        onDone(reply.results);
      };
      ask({ kind: 'solve', tie, known });
      return drop;
    },
  };
}
