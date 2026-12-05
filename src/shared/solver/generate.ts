// Deterministic daily-puzzle generation.
//
// Method: plant a random filled grid (seeded PRNG, no Math.random, no
// crypto), derive its clues, and keep it only when the solver proves it
// has exactly one solution (countSolutions cap 2). Optionally keep only
// puzzles that propagation alone can finish (fair for a human with no
// guessing). Re-roll otherwise. Everything is pure JS — no Node APIs —
// so the server and the browser client can generate the same puzzle from
// the same seed independently.
//
// The make.fun repo itself contains NO generator (main.ts is a solver
// only); this module is new code built on the solver's exact line DP.

import { countSolutions, cluesFromGrid, isLogicSolvable } from './puzzle';
import { FILLED } from './types';
import type { PuzzleDef } from './types';

/** FNV-1a 32-bit string hash — turns a seed string into a uint32. */
export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, deterministic PRNG. Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Rng = () => number;

/** Fill a grid at random with the given filled density (0..1). */
export function plantGrid(rng: Rng, width: number, height: number, density: number): Int8Array {
  const grid = new Int8Array(width * height);
  for (let i = 0; i < grid.length; i++) grid[i] = rng() < density ? FILLED : 0;
  return grid;
}

export interface GenerateOptions {
  width: number;
  height: number;
  /** Any string or number; the same seed always yields the same puzzle. */
  seed: string | number;
  /** When true (default), only accept puzzles propagation alone can solve. */
  requireLogicSolvable?: boolean;
  /** Give up after this many planted grids (default 200). */
  maxAttempts?: number;
  /** Planted-grid density range, sampled uniformly per attempt. */
  densityMin?: number;
  densityMax?: number;
}

export interface GeneratedPuzzle {
  def: PuzzleDef;
  /** The planted grid the clues were derived from (the unique solution). */
  solution: Int8Array;
  /** True when propagation alone finishes the puzzle (no guessing needed). */
  logicSolvable: boolean;
  /** How many grids were planted before one passed the filters. */
  attempts: number;
  seed: string;
}

/**
 * Generate one puzzle. Returns null when no planted grid passed the
 * filters within maxAttempts (raise maxAttempts or widen the density
 * range instead of shipping an unverified puzzle).
 */
export function generatePuzzle(opts: GenerateOptions): GeneratedPuzzle | null {
  const { width, height } = opts;
  const seedStr = String(opts.seed);
  const rng = mulberry32(fnv1a(seedStr));
  const maxAttempts = opts.maxAttempts ?? 200;
  const requireLogic = opts.requireLogicSolvable ?? true;
  const dMin = opts.densityMin ?? 0.42;
  const dMax = opts.densityMax ?? 0.58;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const density = dMin + rng() * (dMax - dMin);
    const planted = plantGrid(rng, width, height, density);
    const { rowClues, colClues } = cluesFromGrid(planted, width, height);
    const def: PuzzleDef = { width, height, rowClues, colClues };
    // Uniqueness proof first: a puzzle with 2+ solutions is unusable.
    const counted = countSolutions(def, 2);
    if (counted.status !== 'complete' || counted.count !== 1) continue;
    const logic = isLogicSolvable(def);
    if (requireLogic && !logic) continue;
    return { def, solution: planted, logicSolvable: logic, attempts: attempt, seed: seedStr };
  }
  return null;
}

/**
 * The daily puzzle for a calendar date: 10x10 on weekdays, 15x15 on
 * weekends (Sat/Sun), seeded by the date string so every player and the
 * server derive the same puzzle. `date` is a Date or a "YYYY-MM-DD"
 * string, interpreted in local time.
 */
export function generateDailyPuzzle(
  date: Date | string,
  opts: { requireLogicSolvable?: boolean } = {},
): GeneratedPuzzle | null {
  const d = typeof date === 'string' ? new Date(`${date}T00:00:00`) : date;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const day = d.getDay(); // 0 = Sunday, 6 = Saturday
  const size = day === 0 || day === 6 ? 15 : 10;
  return generatePuzzle({
    width: size,
    height: size,
    seed: `daily-nonogram-${yyyy}-${mm}-${dd}`,
    requireLogicSolvable: opts.requireLogicSolvable ?? true,
  });
}
