// Self-test for the nonogram solver core. Plain node, zero dependencies.
// Run:  node self-test.mjs          (from this folder)
// Exit code 0 = all checks passed, 1 = any failure.
//
// Checks:
//  1. Every practice puzzle (test-data/practice/i001..i010, copied from the
//     make.fun kit) is solved, and the solution is verified against the
//     clues by the INDEPENDENT checker (solutionMatchesClues), not by the
//     solver agreeing with itself.
//  2. parse/format round-trips.
//  3. Generation: a 10x10 logic-solvable puzzle and a 15x15 puzzle from
//     fixed seeds both have a unique solution (proven by countSolutions),
//     the planted grid matches the solver's solution, and generation is
//     deterministic.
//  4. Daily puzzles: weekday -> 10x10, weekend -> 15x15, deterministic.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  countSolutions,
  formatPuzzleText,
  generateDailyPuzzle,
  generatePuzzle,
  gridToRows,
  parsePuzzleText,
  solutionMatchesClues,
  solvePuzzle,
} from '../src/shared/solver/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures++;
}

function ms(t0) {
  return ((performance.now() - t0) / 1000).toFixed(2) + 's';
}

// --- 1. Practice puzzles -------------------------------------------------
console.log('== practice puzzles (make.fun kit, i001..i010) ==');
const practiceDir = join(here, '..', 'src', 'shared', 'solver', 'test-data', 'practice');
const ids = readdirSync(practiceDir).sort();
for (const id of ids) {
  const text = readFileSync(join(practiceDir, id, 'puzzle.txt'), 'utf8');
  const def = parsePuzzleText(text);
  const t0 = performance.now();
  const result = solvePuzzle(def);
  const elapsed = ms(t0);
  const verified =
    result.status === 'solved' && result.grid !== null && solutionMatchesClues(result.grid, def);
  check(
    `${id} ${def.width}x${def.height}`,
    verified,
    `status=${result.status} verified=${verified} time=${elapsed} work=${result.workUsed} nodes=${result.nodesUsed}`,
  );
  if (verified && result.grid) {
    // Spot-check: print the first solution row so a human can eyeball it.
    console.log(`      row0: ${gridToRows(result.grid, def.width, def.height)[0]}`);
  }
}

// --- 2. Parse/format round-trip ------------------------------------------
console.log('== parse/format round-trip ==');
{
  const text = readFileSync(join(practiceDir, 'i001', 'puzzle.txt'), 'utf8');
  const def = parsePuzzleText(text);
  check('i001 round-trip', formatPuzzleText(def) === text, `bytes ${text.length} -> ${formatPuzzleText(def).length}`);
  let threw = false;
  try {
    parsePuzzleText('not a puzzle');
  } catch {
    threw = true;
  }
  check('malformed input throws', threw);
}

// --- 3. Generation --------------------------------------------------------
console.log('== generation ==');
{
  const t0 = performance.now();
  const gen10 = generatePuzzle({ width: 10, height: 10, seed: 'self-test-10x10', requireLogicSolvable: true });
  check('10x10 logic-solvable generated', gen10 !== null, gen10 ? `attempts=${gen10.attempts} time=${ms(t0)}` : 'no puzzle in 200 attempts');
  if (gen10) {
    const counted = countSolutions(gen10.def, 2);
    check('10x10 uniqueness proven (count == 1)', counted.status === 'complete' && counted.count === 1, `count=${counted.count} status=${counted.status}`);
    const solved = solvePuzzle(gen10.def);
    check(
      '10x10 solver solution == planted grid',
      solved.status === 'solved' && solved.grid !== null && solved.grid.every((v, i) => v === gen10.solution[i]),
    );
    check('10x10 solution matches clues', solved.grid !== null && solutionMatchesClues(solved.grid, gen10.def));
    const again = generatePuzzle({ width: 10, height: 10, seed: 'self-test-10x10', requireLogicSolvable: true });
    check(
      '10x10 generation deterministic',
      again !== null && formatPuzzleText(again.def) === formatPuzzleText(gen10.def),
    );
  }
}
{
  const t0 = performance.now();
  const gen15 = generatePuzzle({ width: 15, height: 15, seed: 'self-test-15x15', requireLogicSolvable: false });
  check('15x15 generated', gen15 !== null, gen15 ? `attempts=${gen15.attempts} logic=${gen15.logicSolvable} time=${ms(t0)}` : 'no puzzle in 200 attempts');
  if (gen15) {
    const counted = countSolutions(gen15.def, 2);
    check('15x15 uniqueness proven (count == 1)', counted.status === 'complete' && counted.count === 1, `count=${counted.count} status=${counted.status}`);
    const solved = solvePuzzle(gen15.def);
    check(
      '15x15 solver solution == planted grid',
      solved.status === 'solved' && solved.grid !== null && solved.grid.every((v, i) => v === gen15.solution[i]),
    );
    check('15x15 solution matches clues', solved.grid !== null && solutionMatchesClues(solved.grid, gen15.def));
  }
}

// --- 4. Daily puzzles ------------------------------------------------------
console.log('== daily puzzles ==');
{
  // 2026-12-09 is a Wednesday -> 10x10; 2026-12-12 is a Saturday -> 15x15.
  const weekday = generateDailyPuzzle('2026-12-09');
  check('2026-12-09 (Wed) is 10x10', weekday !== null && weekday.def.width === 10 && weekday.def.height === 10);
  const weekend = generateDailyPuzzle('2026-12-12');
  check('2026-12-12 (Sat) is 15x15', weekend !== null && weekend.def.width === 15 && weekend.def.height === 15);
  if (weekday) {
    const counted = countSolutions(weekday.def, 2);
    check('daily 10x10 unique', counted.status === 'complete' && counted.count === 1, `count=${counted.count}`);
    const again = generateDailyPuzzle('2026-12-09');
    check('daily deterministic', again !== null && formatPuzzleText(again.def) === formatPuzzleText(weekday.def));
  }
  if (weekend) {
    const counted = countSolutions(weekend.def, 2);
    check('daily 15x15 unique', counted.status === 'complete' && counted.count === 1, `count=${counted.count}`);
  }
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
