// Shared types for the nonogram solver core.
//
// The core is dependency-free, platform-free TypeScript: no fs, no process,
// no console, no Node APIs at all. It runs unchanged in Node, in a browser
// bundle, and inside a Devvit web view. Grids are flat row-major Int8Arrays
// so the solver never allocates per-cell objects on its hot path.

/** Cell states. UNKNOWN is only used while solving; a finished grid has only EMPTY/FILLED. */
export const UNKNOWN = -1;
export const EMPTY = 0;
export const FILLED = 1;

export type CellValue = -1 | 0 | 1;

/** One line's clue: the lengths of its filled blocks, in order. [] = empty line. */
export type Clue = number[];

/** A puzzle is just its dimensions plus one clue list per row and per column. */
export interface PuzzleDef {
  width: number;
  height: number;
  rowClues: Clue[];
  colClues: Clue[];
}

/** A grid is a flat row-major Int8Array of UNKNOWN/EMPTY/FILLED, length width*height. */
export type Grid = Int8Array;

/**
 * Deterministic work budget shared across a solve. Work is counted in line
 * solves, never in wall-clock time, so two runs produce identical results.
 * `globalBudget` is the cap for a whole set; `budget` is the cap for the
 * current puzzle (<= globalBudget).
 */
export interface WorkBudget {
  used: number;
  budget: number;
  globalBudget: number;
  aborted: boolean;
}

export function newWork(budget: number): WorkBudget {
  return { used: 0, budget, globalBudget: budget, aborted: false };
}

export type SolveStatus =
  | 'solved' // a solution was found and verified against every line
  | 'none' // the puzzle provably has no solution
  | 'budget' // node limits ran out (inconclusive — not a proof of anything)
  | 'work'; // the work budget ran out (inconclusive)

export interface SolveResult {
  status: SolveStatus;
  /** The solution grid, only when status is 'solved'. Never a partial guess. */
  grid: Int8Array | null;
  nodesUsed: number;
  workUsed: number;
}

export type CountStatus =
  | 'complete' // the count is exact
  | 'inconclusive'; // the work budget ran out before the count finished

export interface CountResult {
  /** Number of distinct solutions found, capped at the requested maxCount. */
  count: number;
  status: CountStatus;
  workUsed: number;
}
