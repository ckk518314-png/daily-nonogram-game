// The puzzle engine: constraint propagation, probing, and
// belief-propagation-guided depth-first search. Ported from the make.fun
// nonogram solver (main.ts), logic unchanged, types added.
//
// Two deliberate behaviour changes vs the original:
//  1. `solve()` is STRICT: it returns a solution only when the search
//     proved one, and reports 'none' / 'budget' / 'work' otherwise. The
//     original's best-effort fallback (fill remaining unknowns EMPTY and
//     return it as if solved) is gone — a game must never be handed a
//     wrong "solution".
//  2. `countSolutions()` is new: an exhaustive counter (stops at the
//     requested cap) that proves a puzzle has exactly one solution. It
//     reuses propagate / findBranch / pickCell, so it shares the solver's
//     exact line DP, and it reports 'inconclusive' instead of a wrong
//     count when the work budget runs out.

import { LineSolver, WeightedLine } from './line-solver';
import { beliefPropagation } from './belief';
import {
  BP_ITERATIONS,
  BP_MAX_RUNS,
  BP_REFRESH_CERTAINTY,
  BP_REFRESH_ITERATIONS,
  BRANCH_CAP,
  COUNT_WORK_BUDGET,
  PER_PUZZLE_BUDGET,
  PROBE_BATCH,
} from './constants';
import { EMPTY, FILLED, UNKNOWN, newWork } from './types';
import type { Clue, CountResult, PuzzleDef, SolveResult, WorkBudget } from './types';

export type PropagateStatus = 'solved' | 'stalled' | 'contradiction';
export type ProbeStatus = 'solved' | 'progress' | 'stalled' | 'contradiction' | 'aborted';

export interface BranchResult {
  isRow: boolean;
  index: number;
  placements: Int8Array[];
}
export type FindBranchResult = BranchResult | { contradiction: true } | null;

interface SearchOutcome {
  status: 'solved' | 'none' | 'budget' | 'work';
  grid?: Int8Array;
}

export class Puzzle {
  readonly W: number;
  readonly H: number;
  readonly rowClues: Clue[];
  readonly colClues: Clue[];
  readonly work: WorkBudget;
  readonly ls: LineSolver;
  readonly wl: WeightedLine;
  readonly scratch: Int8Array;
  belief: Float64Array | null = null; // last BP marginals for this puzzle
  bpRuns = 0; // BP runs used on this puzzle (first run plus refreshes)
  nodesUsed = 0; // shared node counter for the current attempt
  branchNodeLimit = 400; // max fresh nodes one branch may spend

  constructor(width: number, height: number, rowClues: Clue[], colClues: Clue[], work: WorkBudget) {
    this.W = width;
    this.H = height;
    this.rowClues = rowClues;
    this.colClues = colClues;
    this.work = work;
    const maxN = Math.max(width, height);
    const maxK = Math.max(0, ...rowClues.map((c) => c.length), ...colClues.map((c) => c.length));
    this.ls = new LineSolver(maxN, maxK);
    this.wl = new WeightedLine(maxN, maxK);
    this.scratch = new Int8Array(maxN);
  }

  // Extract a line's cells into scratch and return it.
  rowLine(grid: Int8Array, r: number): Int8Array {
    const s = this.scratch;
    const base = r * this.W;
    for (let c = 0; c < this.W; c++) s[c] = grid[base + c]!;
    return s.subarray(0, this.W);
  }

  colLine(grid: Int8Array, c: number): Int8Array {
    const s = this.scratch;
    for (let r = 0; r < this.H; r++) s[r] = grid[r * this.W + c]!;
    return s.subarray(0, this.H);
  }

  // Propagate to a fixed point. `seedIds` (line ids) starts the queue; when
  // omitted every line is queued. Returns 'solved' | 'stalled' |
  // 'contradiction'. A probe trial seeds only the changed cell's row and
  // column, since the rest of the grid is already at a fixed point.
  // NOTE: a work-budget overrun is also reported as 'contradiction' — check
  // `this.work.aborted` to tell a real contradiction from an overrun.
  propagate(grid: Int8Array, seedIds: number[] | null): PropagateStatus {
    const { W, H } = this;
    const total = H + W;
    const queue: number[] = [];
    const inQueue = new Uint8Array(total);
    const seeds = seedIds ?? Array.from({ length: total }, (_, i) => i);
    for (const i of seeds) {
      queue.push(i);
      inQueue[i] = 1;
    }
    let head = 0;
    let unknowns = W * H;
    for (let i = 0; i < grid.length; i++) if (grid[i]! !== UNKNOWN) unknowns--;
    while (head < queue.length) {
      const id = queue[head++]!;
      inQueue[id] = 0;
      let line: Int8Array;
      let clues: Clue;
      let isRow: boolean;
      if (id < H) {
        line = this.rowLine(grid, id);
        clues = this.rowClues[id]!;
        isRow = true;
      } else {
        line = this.colLine(grid, id - H);
        clues = this.colClues[id - H]!;
        isRow = false;
      }
      this.work.used++;
      if (this.work.used > this.work.budget) {
        this.work.aborted = true;
        return 'contradiction';
      }
      const forced = this.ls.solve(line, clues);
      if (forced === null) return 'contradiction';
      for (const [idx, value] of forced) {
        const gi = isRow ? id * W + idx : idx * W + (id - H);
        if (grid[gi]! !== UNKNOWN) {
          if (grid[gi]! !== value) return 'contradiction';
          continue;
        }
        grid[gi] = value;
        unknowns--;
        const other = isRow ? H + idx : idx;
        if (!inQueue[other]!) {
          queue.push(other);
          inQueue[other] = 1;
        }
      }
    }
    return unknowns === 0 ? 'solved' : 'stalled';
  }

  // Probing (trial and error): try up to `maxCells` unknown cells, most
  // constrained first, both values with propagation on a copy. A value
  // that contradicts forces the other one in the real grid; a trial that
  // completes solves the puzzle. Returns 'solved' | 'progress' (a cell
  // was forced; call again after re-propagating) | 'stalled' (the batch
  // ran out with no force) | 'contradiction' | 'aborted'.
  probe(grid: Int8Array, maxCells: number): ProbeStatus {
    const { W, H } = this;
    const rowUnk = new Int16Array(H);
    const colUnk = new Int16Array(W);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        if (grid[r * W + c]! === UNKNOWN) {
          rowUnk[r] = rowUnk[r]! + 1;
          colUnk[c] = colUnk[c]! + 1;
        }
      }
    }
    const cells: Array<[number, number, number]> = [];
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        if (grid[r * W + c]! === UNKNOWN) cells.push([Math.min(rowUnk[r]!, colUnk[c]!), r, c]);
      }
    }
    if (cells.length === 0) return 'solved';
    cells.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    let tried = 0;
    for (const [, r, c] of cells) {
      if (tried >= maxCells) break;
      const gi = r * W + c;
      if (grid[gi]! !== UNKNOWN) continue;
      tried++;
      for (const value of [FILLED, EMPTY]) {
        const trial = grid.slice();
        trial[gi] = value;
        const st = this.propagate(trial, [r, H + c]);
        if (this.work.aborted) return 'aborted';
        if (st === 'solved') {
          grid.set(trial);
          return 'solved';
        }
        if (st === 'contradiction') {
          const other = value === FILLED ? EMPTY : FILLED;
          grid[gi] = other;
          const st2 = this.propagate(grid, [r, H + c]);
          if (this.work.aborted) return 'aborted';
          if (st2 === 'contradiction') return 'contradiction';
          if (st2 === 'solved') return 'solved';
          return 'progress';
        }
      }
    }
    return 'stalled';
  }

  // Pick the unknown cell of the line (row or column) with the fewest
  // unknown cells; deterministic tie-break by line order, then position.
  pickCell(grid: Int8Array): number {
    const { W, H } = this;
    let bestLine = -1;
    let bestCount = Infinity;
    let bestIsRow = true;
    for (let r = 0; r < H; r++) {
      let count = 0;
      const base = r * W;
      for (let c = 0; c < W; c++) if (grid[base + c]! === UNKNOWN) count++;
      if (count > 0 && count < bestCount) {
        bestCount = count;
        bestLine = r;
        bestIsRow = true;
      }
    }
    for (let c = 0; c < W; c++) {
      let count = 0;
      for (let r = 0; r < H; r++) if (grid[r * W + c]! === UNKNOWN) count++;
      if (count > 0 && count < bestCount) {
        bestCount = count;
        bestLine = c;
        bestIsRow = false;
      }
    }
    if (bestLine < 0) return -1;
    if (bestIsRow) {
      const base = bestLine * W;
      for (let c = 0; c < W; c++) if (grid[base + c]! === UNKNOWN) return base + c;
    } else {
      for (let r = 0; r < H; r++) if (grid[r * W + bestLine]! === UNKNOWN) return r * W + bestLine;
    }
    return -1;
  }

  // Find a line to branch on: the line (row or column) with the fewest
  // unknown cells whose consistent placements number between 2 and
  // BRANCH_CAP. Returns { isRow, index, placements } or null.
  findBranch(grid: Int8Array): FindBranchResult {
    const { W, H } = this;
    const lines: Array<[number, boolean, number]> = [];
    for (let r = 0; r < H; r++) {
      let count = 0;
      const base = r * W;
      for (let c = 0; c < W; c++) if (grid[base + c]! === UNKNOWN) count++;
      if (count > 0) lines.push([count, true, r]);
    }
    for (let c = 0; c < W; c++) {
      let count = 0;
      for (let r = 0; r < H; r++) if (grid[r * W + c]! === UNKNOWN) count++;
      if (count > 0) lines.push([count, false, c]);
    }
    lines.sort((a, b) => a[0] - b[0]);
    for (const [, isRow, index] of lines) {
      const line = isRow ? this.rowLine(grid, index) : this.colLine(grid, index);
      const clues = isRow ? this.rowClues[index]! : this.colClues[index]!;
      this.work.used++;
      if (this.work.used > this.work.budget) {
        this.work.aborted = true;
        return null;
      }
      const placements = this.ls.enumerate(line, clues, BRANCH_CAP);
      if (placements === null) continue; // too many placements: try another line
      if (placements.length === 0) return { contradiction: true };
      if (placements.length === 1) continue; // propagation would have forced it
      return { isRow, index, placements };
    }
    return null;
  }

  // Pick the next branching cell from belief propagation: the unknown cell
  // whose marginal is most certain, with its likelier value. Runs BP when
  // there are no beliefs yet, and refreshes them (bounded) when the most
  // certain remaining cell is unsure. Returns { cell, value } or null when
  // BP is unavailable or no cell is unknown.
  bpPick(grid: Int8Array): { cell: number; value: number } | null {
    const { W, H } = this;
    const N = W * H;
    let best = -1;
    let bestCell = -1;
    let bestValue = FILLED;
    if (this.belief) {
      for (let i = 0; i < N; i++) {
        if (grid[i]! !== UNKNOWN) continue;
        const d = Math.abs(this.belief[i]! - 0.5);
        if (d > best) {
          best = d;
          bestCell = i;
          bestValue = this.belief[i]! >= 0.5 ? FILLED : EMPTY;
        }
      }
    }
    if (!this.belief || best < BP_REFRESH_CERTAINTY) {
      if (this.bpRuns >= BP_MAX_RUNS || this.work.aborted) {
        if (!this.belief) return null;
      } else {
        const iterations = this.bpRuns === 0 ? BP_ITERATIONS : BP_REFRESH_ITERATIONS;
        this.bpRuns++;
        const fresh = beliefPropagation(this, grid, iterations, this.work);
        if (fresh) this.belief = fresh;
        if (!this.belief) return null;
        best = -1;
        bestCell = -1;
        for (let i = 0; i < N; i++) {
          if (grid[i]! !== UNKNOWN) continue;
          const d = Math.abs(this.belief[i]! - 0.5);
          if (d > best) {
            best = d;
            bestCell = i;
            bestValue = this.belief[i]! >= 0.5 ? FILLED : EMPTY;
          }
        }
      }
    }
    if (bestCell < 0) return null;
    return { cell: bestCell, value: bestValue };
  }

  // Depth-first search with propagation and belief-propagation-guided
  // branching. `limit` is the absolute node-counter ceiling for this
  // subtree (the lesser of the attempt's global cap and the current
  // branch's node allowance). Each branch may spend at most
  // branchNodeLimit fresh nodes, measured as a delta from the shared
  // counter when the branch starts — so a wrong early guess is abandoned
  // cheaply instead of consuming the whole budget, and the allowance does
  // not shrink with depth. `seedIds` seeds the first propagation with
  // only the lines that changed since the parent (a child differs by one
  // cell, so its row and column).
  search(grid: Int8Array, seedIds: number[] | null, limit: number): SearchOutcome {
    this.nodesUsed++;
    if (this.nodesUsed > limit) return { status: 'budget' };
    const status = this.propagate(grid, seedIds);
    if (status === 'solved') return { status: 'solved', grid };
    // propagate reports a work-budget overrun as 'contradiction' too, so
    // check the abort flag first.
    if (this.work.aborted) return { status: 'work' };
    if (status === 'contradiction') return { status: 'none' };
    const pick = this.bpPick(grid);
    let options: Array<{ grid: Int8Array; seed: number[] | null }> | null;
    if (pick) {
      const r = Math.floor(pick.cell / this.W);
      const c = pick.cell % this.W;
      options = [pick.value, 1 - pick.value].map((value) => {
        const next = grid.slice();
        next[pick.cell] = value;
        return { grid: next, seed: [r, this.H + c] };
      });
    } else {
      // BP unavailable: fall back to probing, then line/cell branching.
      for (;;) {
        const ps = this.probe(grid, PROBE_BATCH);
        if (ps === 'solved') return { status: 'solved', grid };
        if (ps === 'contradiction') return { status: 'none' };
        if (ps === 'aborted' || this.work.aborted) return { status: 'work' };
        if (ps === 'progress') continue;
        break;
      }
      const branch = this.findBranch(grid);
      if (branch && 'contradiction' in branch) return { status: 'none' };
      if (this.work.aborted) return { status: 'work' };
      if (branch) {
        options = branch.placements.map((placement) => {
          const next = grid.slice();
          if (branch.isRow) {
            const base = branch.index * this.W;
            for (let i = 0; i < placement.length; i++) {
              if (next[base + i]! === UNKNOWN) next[base + i] = placement[i]!;
            }
          } else {
            for (let rr = 0; rr < placement.length; rr++) {
              const gi = rr * this.W + branch.index;
              if (next[gi]! === UNKNOWN) next[gi] = placement[rr]!;
            }
          }
          return { grid: next, seed: null };
        });
      } else {
        const cell = this.pickCell(grid);
        if (cell < 0) return { status: 'solved', grid };
        const r = Math.floor(cell / this.W);
        const c = cell % this.W;
        options = [FILLED, EMPTY].map((value) => {
          const next = grid.slice();
          next[cell] = value;
          return { grid: next, seed: [r, this.H + c] };
        });
      }
    }
    // Try the options in order. Each gets its own fresh-node allowance,
    // capped by the subtree ceiling.
    let anyBudget = false;
    for (const opt of options) {
      const optLimit = Math.min(limit, this.nodesUsed + this.branchNodeLimit);
      const r = this.search(opt.grid, opt.seed, optLimit);
      if (r.status === 'solved') return r;
      if (r.status === 'work') return r;
      if (r.status === 'budget') anyBudget = true;
      // 'none' means this option is proven impossible; try the next.
    }
    return { status: anyBudget ? 'budget' : 'none' };
  }

  // Strict solve: returns a verified solution, or a status explaining why
  // there is none. Iterative deepening on the node limits: a wrong early
  // guess can only spend its branch allowance, so a small allowance first
  // keeps the cost of a mistake low; a bigger allowance retries when the
  // search ran out of nodes. Two attempts: the first covers every puzzle
  // whose correct path is short, the second is effectively unbounded, so
  // a hard puzzle whose correct path is long (tens of thousands of nodes)
  // can still finish; the work budget caps it.
  // (Measured on the practice set: the mid tier needs up to ~900 nodes in
  // its root subtree, the hard tier ~30,000.)
  solve(): SolveResult {
    const attempts = [
      { nodeCap: 8000, branchLimit: 1600 },
      { nodeCap: 200000, branchLimit: 100000 },
    ];
    for (const att of attempts) {
      this.nodesUsed = 0;
      this.branchNodeLimit = att.branchLimit;
      this.work.aborted = false;
      const grid = new Int8Array(this.W * this.H).fill(UNKNOWN);
      const r = this.search(grid, null, att.nodeCap);
      if (r.status === 'solved' && r.grid) {
        return { status: 'solved', grid: r.grid, nodesUsed: this.nodesUsed, workUsed: this.work.used };
      }
      if (r.status === 'work' || r.status === 'none') {
        return { status: r.status, grid: null, nodesUsed: this.nodesUsed, workUsed: this.work.used };
      }
      if (this.work.aborted) {
        return { status: 'work', grid: null, nodesUsed: this.nodesUsed, workUsed: this.work.used };
      }
      // 'budget' — retry with the larger allowance.
    }
    return { status: 'budget', grid: null, nodesUsed: this.nodesUsed, workUsed: this.work.used };
  }
}

// ---------------------------------------------------------------------------
// Standalone helpers (no Puzzle instance needed)
// ---------------------------------------------------------------------------

/** Solve one puzzle definition. Strict: grid is non-null only on 'solved'. */
export function solvePuzzle(def: PuzzleDef, workBudget: number = PER_PUZZLE_BUDGET): SolveResult {
  const work = newWork(workBudget);
  const puzzle = new Puzzle(def.width, def.height, def.rowClues, def.colClues, work);
  return puzzle.solve();
}

/**
 * Count distinct solutions, up to `maxCount` (default 2 — enough to prove
 * uniqueness: count 1 = unique, count 2 = not unique). Exhaustive DFS over
 * propagate + whole-line placements + single cells, so every branch covers
 * all possibilities for the line/cell it splits on. Reports
 * 'inconclusive' instead of a wrong count when the work budget runs out.
 */
export function countSolutions(
  def: PuzzleDef,
  maxCount: number = 2,
  workBudget: number = COUNT_WORK_BUDGET,
): CountResult {
  const work = newWork(workBudget);
  const puzzle = new Puzzle(def.width, def.height, def.rowClues, def.colClues, work);
  let count = 0;
  let inconclusive = false;

  const dfs = (grid: Int8Array, seedIds: number[] | null): boolean => {
    const st = puzzle.propagate(grid, seedIds);
    if (st === 'solved') {
      count += 1;
      return count >= maxCount;
    }
    if (st === 'contradiction') {
      if (work.aborted) inconclusive = true;
      return false;
    }
    const branch = puzzle.findBranch(grid);
    if (work.aborted) {
      inconclusive = true;
      return true;
    }
    if (branch && 'contradiction' in branch) return false;
    if (branch) {
      for (const placement of branch.placements) {
        const next = grid.slice();
        if (branch.isRow) {
          const base = branch.index * puzzle.W;
          for (let i = 0; i < placement.length; i++) {
            if (next[base + i]! === UNKNOWN) next[base + i] = placement[i]!;
          }
        } else {
          for (let r = 0; r < placement.length; r++) {
            const gi = r * puzzle.W + branch.index;
            if (next[gi]! === UNKNOWN) next[gi] = placement[r]!;
          }
        }
        if (dfs(next, null)) return true;
      }
      return false;
    }
    const cell = puzzle.pickCell(grid);
    if (cell < 0) {
      // No unknown cells left but propagate said 'stalled' — cannot happen
      // in practice; count the grid as a solution rather than looping.
      count += 1;
      return count >= maxCount;
    }
    const r = Math.floor(cell / puzzle.W);
    const c = cell % puzzle.W;
    for (const value of [FILLED, EMPTY]) {
      const next = grid.slice();
      next[cell] = value;
      if (dfs(next, [r, puzzle.H + c])) return true;
    }
    return false;
  };

  const grid = new Int8Array(def.width * def.height).fill(UNKNOWN);
  dfs(grid, null);
  return { count, status: inconclusive ? 'inconclusive' : 'complete', workUsed: work.used };
}

/**
 * True when propagation alone (exact line solving to a fixed point, no
 * probing, no guessing) finishes the puzzle. Used to grade generated
 * puzzles: logic-solvable = fair for a human with no guessing; otherwise
 * the puzzle needs trial-and-error and is a harder tier.
 */
export function isLogicSolvable(def: PuzzleDef, workBudget: number = PER_PUZZLE_BUDGET): boolean {
  const work = newWork(workBudget);
  const puzzle = new Puzzle(def.width, def.height, def.rowClues, def.colClues, work);
  const grid = new Int8Array(def.width * def.height).fill(UNKNOWN);
  return puzzle.propagate(grid, null) === 'solved';
}

/** Parse the make.fun puzzle.txt format: "<width> <height>", then one clue
 *  line per row, then one per column; an empty clue is "0". Throws on
 *  malformed input. */
export function parsePuzzleText(text: string): PuzzleDef {
  const lines = text.trim().split('\n').map((l) => l.trim());
  if (lines.length < 1 || lines[0]! === '') throw new Error('empty puzzle text');
  const dims = lines[0]!.split(/\s+/).map(Number);
  if (dims.length !== 2 || dims.some((n) => !Number.isInteger(n) || n <= 0)) {
    throw new Error(`bad dimensions line: "${lines[0]!}"`);
  }
  const width = dims[0]!;
  const height = dims[1]!;
  const readClue = (line: string | undefined): Clue => {
    if (line === undefined) throw new Error('puzzle text has fewer lines than width + height + 1');
    if (line === '0' || line === '') return [];
    const nums = line.split(/\s+/).map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n <= 0)) throw new Error(`bad clue line: "${line}"`);
    return nums;
  };
  const rowClues: Clue[] = [];
  for (let r = 0; r < height; r++) rowClues.push(readClue(lines[1 + r]!));
  const colClues: Clue[] = [];
  for (let c = 0; c < width; c++) colClues.push(readClue(lines[1 + height + c]!));
  return { width, height, rowClues, colClues };
}

/** Serialize a puzzle back to puzzle.txt format (round-trips parsePuzzleText). */
export function formatPuzzleText(def: PuzzleDef): string {
  const fmt = (clue: Clue): string => (clue.length === 0 ? '0' : clue.join(' '));
  const lines = [`${def.width} ${def.height}`, ...def.rowClues.map(fmt), ...def.colClues.map(fmt)];
  return lines.join('\n') + '\n';
}

/** Derive the clue lists of a filled grid (EMPTY/FILLED only). */
export function cluesFromGrid(
  grid: Int8Array,
  width: number,
  height: number,
): { rowClues: Clue[]; colClues: Clue[] } {
  const lineClues = (cells: Int8Array): Clue => {
    const clues: Clue = [];
    let run = 0;
    for (let i = 0; i <= cells.length; i++) {
      if (i < cells.length && cells[i]! === FILLED) run++;
      else if (run > 0) {
        clues.push(run);
        run = 0;
      }
    }
    return clues;
  };
  const rowClues: Clue[] = [];
  for (let r = 0; r < height; r++) rowClues.push(lineClues(grid.subarray(r * width, (r + 1) * width)));
  const colClues: Clue[] = [];
  const col = new Int8Array(height);
  for (let c = 0; c < width; c++) {
    for (let r = 0; r < height; r++) col[r] = grid[r * width + c]!;
    colClues.push(lineClues(col));
  }
  return { rowClues, colClues };
}

/**
 * Independent verifier: derive the clues of a finished grid and compare
 * them with the puzzle's clues. Does not use the solver, so it catches a
 * solver bug instead of agreeing with it.
 */
export function solutionMatchesClues(grid: Int8Array, def: PuzzleDef): boolean {
  if (grid.length !== def.width * def.height) return false;
  for (let i = 0; i < grid.length; i++) if (grid[i]! !== EMPTY && grid[i]! !== FILLED) return false;
  const { rowClues, colClues } = cluesFromGrid(grid, def.width, def.height);
  const same = (a: Clue, b: Clue): boolean => a.length === b.length && a.every((v, i) => v === b[i]!);
  return def.rowClues.every((c, i) => same(c, rowClues[i]!)) && def.colClues.every((c, i) => same(c, colClues[i]!));
}

/** Render a finished grid as '#' / '.' rows (the make.fun solution.txt format). */
export function gridToRows(grid: Int8Array, width: number, height: number): string[] {
  const rows: string[] = [];
  for (let r = 0; r < height; r++) {
    let row = '';
    for (let c = 0; c < width; c++) row += grid[r * width + c]! === FILLED ? '#' : '.';
    rows.push(row);
  }
  return rows;
}
