// Exact and weighted line solving by dynamic programming over clue
// placements. Ported from the make.fun nonogram solver (main.ts), logic
// unchanged, types added. No I/O, no platform APIs.

import { EMPTY, FILLED, UNKNOWN } from './types';
import type { Clue } from './types';

export class LineSolver {
  // Reusable scratch, sized for the largest line of the puzzle.
  readonly w: number;
  readonly A: Uint8Array;
  readonly B: Uint8Array;
  readonly C: Uint8Array;
  readonly D: Uint8Array;
  readonly notEmpty: Uint16Array;
  readonly diff: Int16Array;
  readonly maybeEmpty: Uint8Array;
  readonly line: Int8Array;

  constructor(maxN: number, maxK: number) {
    const w = maxN + 1;
    const size = (maxK + 1) * w;
    this.w = w;
    this.A = new Uint8Array(size);
    this.B = new Uint8Array(size);
    this.C = new Uint8Array(size);
    this.D = new Uint8Array(size);
    this.notEmpty = new Uint16Array(maxN + 1);
    this.diff = new Int16Array(maxN + 1);
    this.maybeEmpty = new Uint8Array(maxN);
    this.line = new Int8Array(maxN);
  }

  // Compute the prefix/suffix placement tables for one line. Returns false
  // when the line has no consistent completion. The tables stay on `this`
  // for the caller to reuse (enumeration reads A and C).
  computeTables(line: Int8Array, clues: Clue): boolean {
    const n = line.length;
    const k = clues.length;
    const w = this.w;
    const { A, B, C, D, notEmpty } = this;
    notEmpty[0] = 0;
    for (let i = 0; i < n; i++) notEmpty[i + 1] = notEmpty[i]! + (line[i]! !== EMPTY ? 1 : 0);
    A.fill(0, 0, (k + 1) * w);
    B.fill(0, 0, (k + 1) * w);
    C.fill(0, 0, (k + 1) * w);
    D.fill(0, 0, (k + 1) * w);
    A[0] = 1;
    for (let p = 1; p <= n; p++) A[p] = A[p - 1]! && line[p - 1]! !== FILLED ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const b = clues[j - 1]!;
      const base = j * w;
      const prev = (j - 1) * w;
      for (let p = 1; p <= n; p++) {
        if ((A[base + p - 1]! || B[base + p - 1]!) && line[p - 1]! !== FILLED) A[base + p] = 1;
        if (p - b >= 0 && notEmpty[p]! - notEmpty[p - b]! === b && A[prev + p - b]!) B[base + p] = 1;
      }
    }
    C[k * w + n] = 1;
    for (let p = n - 1; p >= 0; p--) C[k * w + p] = C[k * w + p + 1]! && line[p]! !== FILLED ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const b = clues[j]!;
      const base = j * w;
      const next = (j + 1) * w;
      for (let p = n - 1; p >= 0; p--) {
        if ((C[base + p + 1]! || D[base + p + 1]!) && line[p]! !== FILLED) C[base + p] = 1;
        if (p + b <= n && notEmpty[p + b]! - notEmpty[p]! === b && C[next + p + b]!) D[base + p] = 1;
      }
    }
    return !!(A[k * w + n]! || B[k * w + n]!);
  }

  // Enumerate every full placement of the line consistent with its known
  // cells, up to `cap` placements. Returns the placements (each an
  // Int8Array of EMPTY/FILLED), or null when there are more than `cap`.
  // Returns [] when the line has no consistent placement at all.
  enumerate(line: Int8Array, clues: Clue, cap: number): Int8Array[] | null {
    const n = line.length;
    const k = clues.length;
    if (!this.computeTables(line, clues)) return [];
    const w = this.w;
    const { A, C, notEmpty } = this;
    const starts: number[][] = [];
    for (let j = 0; j < k; j++) {
      const b = clues[j]!;
      const list: number[] = [];
      for (let s = 0; s + b <= n; s++) {
        if (A[j * w + s]! && notEmpty[s + b]! - notEmpty[s]! === b && C[(j + 1) * w + s + b]!) list.push(s);
      }
      starts.push(list);
    }
    const out: Int8Array[] = [];
    const assign = new Int8Array(n); // blocks marked FILLED, gaps EMPTY
    const rec = (j: number, minStart: number): void => {
      if (out.length > cap) return;
      if (j === k) {
        for (let p = minStart; p < n; p++) if (line[p]! === FILLED) return;
        out.push(assign.slice());
        return;
      }
      const b = clues[j]!;
      for (const s of starts[j]!) {
        if (s < minStart) continue;
        let ok = true;
        for (let p = minStart; p < s; p++) {
          if (line[p]! === FILLED) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        for (let p = s; p < s + b; p++) assign[p] = FILLED;
        rec(j + 1, s + b + 1);
        for (let p = s; p < s + b; p++) assign[p] = EMPTY;
        if (out.length > cap) return;
      }
    };
    rec(0, 0);
    return out.length > cap ? null : out;
  }

  // Solve one line in place of `src` (length n, values UNKNOWN/EMPTY/FILLED)
  // against `clues`. Returns:
  //   null  — the line has no consistent completion (contradiction);
  //   array — [index, value] pairs forced by this line (possibly empty).
  solve(src: Int8Array, clues: Clue): Array<[number, number]> | null {
    const n = src.length;
    const k = clues.length;
    const w = this.w;
    const { A, B, C, D, notEmpty, diff, maybeEmpty, line } = this;
    for (let i = 0; i < n; i++) line[i] = src[i]!;

    // Fast path: a fully known line is checked directly against its clues.
    let unknowns = 0;
    for (let i = 0; i < n; i++) if (line[i]! === UNKNOWN) unknowns++;
    if (unknowns === 0) {
      let ci = 0;
      let run = 0;
      for (let i = 0; i <= n; i++) {
        const filled = i < n && line[i]! === FILLED;
        if (filled) {
          run++;
        } else if (run > 0) {
          if (ci >= k || clues[ci]! !== run) return null;
          ci++;
          run = 0;
        }
      }
      return ci === k ? [] : null;
    }

    // Prefix sums: notEmpty[i] counts cells in [0, i) that may be filled.
    // NOTE: pass a subarray of exactly n cells — this.line is sized for
    // the puzzle's longest line and may hold stale cells past n.
    if (!this.computeTables(line.subarray(0, n), clues)) return null;

    // Possibly filled: for each clue, every start that can belong to a full
    // placement marks its span; a difference array turns spans into counts.
    diff.fill(0, 0, n + 1);
    for (let j = 0; j < k; j++) {
      const b = clues[j]!;
      const aBase = j * w;
      const cBase = (j + 1) * w;
      for (let s = 0; s + b <= n; s++) {
        if (A[aBase + s]! && notEmpty[s + b]! - notEmpty[s]! === b && C[cBase + s + b]!) {
          diff[s] = diff[s]! + 1;
          diff[s + b] = diff[s + b]! - 1;
        }
      }
    }

    // Possibly empty: cell c can sit in the gap between clue j-1 and clue j.
    maybeEmpty.fill(0, 0, n);
    for (let j = 0; j <= k; j++) {
      const fBase = j * w;
      for (let c = 0; c < n; c++) {
        if (!maybeEmpty[c]! && (A[fBase + c]! || B[fBase + c]!) && (C[fBase + c + 1]! || D[fBase + c + 1]!)) {
          maybeEmpty[c] = 1;
        }
      }
    }

    const forced: Array<[number, number]> = [];
    let cover = 0;
    for (let c = 0; c < n; c++) {
      cover += diff[c]!;
      if (line[c]! !== UNKNOWN) continue;
      const canFill = cover > 0;
      const canEmpty = maybeEmpty[c]! === 1;
      if (!canFill && !canEmpty) return null;
      if (canFill && !canEmpty) forced.push([c, FILLED]);
      else if (canEmpty && !canFill) forced.push([c, EMPTY]);
    }
    return forced;
  }
}

// Weighted line DP: the same prefix/suffix placement tables as LineSolver,
// but with real-valued weights, computing each cell's marginal probability
// of being filled or empty over all consistent placements, weighted by the
// incoming messages. Used by belief propagation.
export class WeightedLine {
  readonly w: number;
  readonly A: Float64Array;
  readonly B: Float64Array;
  readonly C: Float64Array;
  readonly D: Float64Array;
  readonly preF: Float64Array;
  readonly effF: Float64Array;
  readonly effE: Float64Array;
  readonly diff: Float64Array;
  /** Marginal P(cell filled) per cell, filled by the last marginals() call. */
  readonly pFill: Float64Array;
  /** Marginal P(cell empty) per cell, filled by the last marginals() call. */
  readonly pEmpty: Float64Array;

  constructor(maxN: number, maxK: number) {
    const w = maxN + 1;
    const size = (maxK + 1) * w;
    this.w = w;
    this.A = new Float64Array(size);
    this.B = new Float64Array(size);
    this.C = new Float64Array(size);
    this.D = new Float64Array(size);
    this.preF = new Float64Array(maxN + 1);
    this.effF = new Float64Array(maxN);
    this.effE = new Float64Array(maxN);
    this.diff = new Float64Array(maxN + 1);
    this.pFill = new Float64Array(maxN);
    this.pEmpty = new Float64Array(maxN);
  }

  // line: Int8Array; clues; wF/wE: Float64Array(n) incoming weights in (0, 1].
  // Returns false when the line has no consistent completion; otherwise
  // fills pFill/pEmpty with the marginal probabilities (they sum to 1).
  marginals(line: Int8Array, clues: Clue, wF: Float64Array, wE: Float64Array): boolean {
    const n = line.length;
    const k = clues.length;
    const w = this.w;
    const { A, B, C, D, preF, effF, effE, diff, pFill, pEmpty } = this;
    const EPS = 1e-12;
    for (let i = 0; i < n; i++) {
      effF[i] = line[i]! === EMPTY ? EPS : Math.max(wF[i]!, EPS);
      effE[i] = line[i]! === FILLED ? EPS : Math.max(wE[i]!, EPS);
    }
    preF[0] = 1;
    for (let i = 0; i < n; i++) preF[i + 1] = preF[i]! * effF[i]!;
    A.fill(0, 0, (k + 1) * w);
    B.fill(0, 0, (k + 1) * w);
    C.fill(0, 0, (k + 1) * w);
    D.fill(0, 0, (k + 1) * w);
    A[0] = 1;
    for (let p = 1; p <= n; p++) A[p] = A[p - 1]! * effE[p - 1]!;
    for (let j = 1; j <= k; j++) {
      const b = clues[j - 1]!;
      const base = j * w;
      const prev = (j - 1) * w;
      for (let p = 1; p <= n; p++) {
        A[base + p] = (A[base + p - 1]! + B[base + p - 1]!) * effE[p - 1]!;
        if (p - b >= 0) B[base + p] = A[prev + p - b]! * (preF[p]! / preF[p - b]!);
      }
    }
    C[k * w + n] = 1;
    for (let p = n - 1; p >= 0; p--) C[k * w + p] = C[k * w + p + 1]! * effE[p]!;
    for (let j = k - 1; j >= 0; j--) {
      const b = clues[j]!;
      const base = j * w;
      const next = (j + 1) * w;
      for (let p = n - 1; p >= 0; p--) {
        C[base + p] = (C[base + p + 1]! + D[base + p + 1]!) * effE[p]!;
        if (p + b <= n) D[base + p] = C[next + p + b]! * (preF[p + b]! / preF[p]!);
      }
    }
    const Z = A[k * w + n]! + B[k * w + n]!;
    if (!(Z > 0)) return false;
    diff.fill(0, 0, n + 1);
    for (let j = 0; j < k; j++) {
      const b = clues[j]!;
      const aBase = j * w;
      const cBase = (j + 1) * w;
      for (let s = 0; s + b <= n; s++) {
        const v = A[aBase + s]! * (preF[s + b]! / preF[s]!) * C[cBase + s + b]!;
        if (v > 0) {
          diff[s] = diff[s]! + v;
          diff[s + b] = diff[s + b]! - v;
        }
      }
    }
    let cover = 0;
    for (let c = 0; c < n; c++) {
      cover += diff[c]!;
      // Marginals are probabilities; clamp away floating-point drift so a
      // slightly negative value cannot poison the next message.
      pFill[c] = Math.min(1, Math.max(0, cover / Z));
      let pe = 0;
      for (let j = 0; j <= k; j++) {
        const f = A[j * w + c]! + B[j * w + c]!;
        const e = C[j * w + c + 1]! + D[j * w + c + 1]!;
        pe += f * e;
      }
      pEmpty[c] = Math.min(1, Math.max(0, (effE[c]! * pe) / Z));
    }
    return true;
  }
}
