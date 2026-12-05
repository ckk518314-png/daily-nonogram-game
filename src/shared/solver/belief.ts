// Loopy belief propagation over one puzzle's grid: each row and column is a
// factor, each cell a binary variable. Row factors send messages to cells
// from the column messages and vice versa, damped, for a fixed number of
// iterations. Ported from the make.fun nonogram solver (main.ts), logic
// unchanged. Pure arithmetic — no I/O, no platform APIs.

import { BP_DAMPING } from './constants';
import type { Clue, WorkBudget } from './types';
import type { WeightedLine } from './line-solver';

/** The minimal shape belief propagation needs from a puzzle (structural, so
 *  the Puzzle class in puzzle.ts satisfies it without a circular import). */
export interface BeliefPuzzleLike {
  W: number;
  H: number;
  rowClues: Clue[];
  colClues: Clue[];
  wl: WeightedLine;
}

/**
 * Returns a Float64Array of P(cell filled) per cell (row-major), or null
 * when a line is unsatisfiable under the current grid. Fully deterministic:
 * fixed iteration count, no clock, no randomness. Stops early (returning
 * the messages so far) when the work budget is spent.
 */
export function beliefPropagation(
  puzzle: BeliefPuzzleLike,
  grid: Int8Array,
  iterations: number,
  work: WorkBudget,
): Float64Array | null {
  const { W, H } = puzzle;
  const N = W * H;
  const wl = puzzle.wl;
  const msgR = new Float64Array(2 * N).fill(0.5);
  const msgC = new Float64Array(2 * N).fill(0.5);
  const wF = new Float64Array(Math.max(W, H));
  const wE = new Float64Array(Math.max(W, H));
  const line = new Int8Array(Math.max(W, H));
  for (let it = 0; it < iterations; it++) {
    // Stop early when the work budget is spent; the messages so far still
    // give usable (if less converged) marginals.
    if (work.used > work.budget) break;
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const gi = r * W + c;
        wF[c] = msgC[2 * gi]!;
        wE[c] = msgC[2 * gi + 1]!;
        line[c] = grid[gi]!;
      }
      work.used += 3;
      if (!wl.marginals(line.subarray(0, W), puzzle.rowClues[r]!, wF, wE)) return null;
      for (let c = 0; c < W; c++) {
        const gi = r * W + c;
        // Outgoing message: divide out the incoming weight, normalize,
        // and clamp into (0,1) so numerical drift cannot push a message
        // negative or above 1 (an invalid weight makes the next line's
        // weighted DP report no consistent placement).
        let nf = wl.pFill[c]! / Math.max(wF[c]!, 1e-12);
        let ne = wl.pEmpty[c]! / Math.max(wE[c]!, 1e-12);
        if (!(nf > 0)) nf = 0;
        if (!(ne > 0)) ne = 0;
        const s = nf + ne;
        if (s > 0) {
          nf /= s;
          ne /= s;
        } else {
          nf = 0.5;
          ne = 0.5;
        }
        nf = Math.min(1 - 1e-9, Math.max(1e-9, nf));
        ne = Math.min(1 - 1e-9, Math.max(1e-9, ne));
        msgR[2 * gi] = (1 - BP_DAMPING) * msgR[2 * gi]! + BP_DAMPING * nf;
        msgR[2 * gi + 1] = (1 - BP_DAMPING) * msgR[2 * gi + 1]! + BP_DAMPING * ne;
      }
    }
    for (let c = 0; c < W; c++) {
      for (let r = 0; r < H; r++) {
        const gi = r * W + c;
        wF[r] = msgR[2 * gi]!;
        wE[r] = msgR[2 * gi + 1]!;
        line[r] = grid[gi]!;
      }
      work.used += 3;
      if (!wl.marginals(line.subarray(0, H), puzzle.colClues[c]!, wF, wE)) return null;
      for (let r = 0; r < H; r++) {
        const gi = r * W + c;
        let nf = wl.pFill[r]! / Math.max(wF[r]!, 1e-12);
        let ne = wl.pEmpty[r]! / Math.max(wE[r]!, 1e-12);
        if (!(nf > 0)) nf = 0;
        if (!(ne > 0)) ne = 0;
        const s = nf + ne;
        if (s > 0) {
          nf /= s;
          ne /= s;
        } else {
          nf = 0.5;
          ne = 0.5;
        }
        nf = Math.min(1 - 1e-9, Math.max(1e-9, nf));
        ne = Math.min(1 - 1e-9, Math.max(1e-9, ne));
        msgC[2 * gi] = (1 - BP_DAMPING) * msgC[2 * gi]! + BP_DAMPING * nf;
        msgC[2 * gi + 1] = (1 - BP_DAMPING) * msgC[2 * gi + 1]! + BP_DAMPING * ne;
      }
    }
  }
  const belief = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const f = msgR[2 * i]! * msgC[2 * i]!;
    const e = msgR[2 * i + 1]! * msgC[2 * i + 1]!;
    belief[i] = f / (f + e);
  }
  return belief;
}
