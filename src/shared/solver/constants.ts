// Tunable budgets for the solver. All deterministic (counts, never the
// wall clock). The make.fun originals solved the whole 10-puzzle practice
// set inside WORK_BUDGET = 1,200,000 with PER_PUZZLE_BUDGET = 600,000; the
// game-size puzzles (10x10 / 15x15) use a tiny fraction of that.

// Deterministic work budget, shared across a whole set: every line solve
// (full DP or fast-path check) counts one unit.
export const WORK_BUDGET = 1200000;

// Each puzzle gets at most this much fresh work, so one hard puzzle cannot
// starve the rest of the set; the global WORK_BUDGET still caps the total.
export const PER_PUZZLE_BUDGET = 600000;

// A line is branched on only when its consistent placements number at most
// this many; more placements than that, and the search tries a tighter line.
export const BRANCH_CAP = 64;

// How many unknown cells one probing call tries (most constrained first)
// before the search branches instead of probing further.
export const PROBE_BATCH = 48;

// Belief propagation (loopy BP) over the grid: rows and columns are
// factors, cells binary variables. Iterations and damping are fixed, so
// the run is deterministic.
export const BP_ITERATIONS = 40;
export const BP_REFRESH_ITERATIONS = 25;
export const BP_DAMPING = 0.5;
// Re-run BP while the most certain remaining cell is less certain than this.
export const BP_REFRESH_CERTAINTY = 0.35;
// At most this many BP runs per puzzle (the first plus refreshes).
export const BP_MAX_RUNS = 5;

// Work budget for uniqueness counting (countSolutions). Game-size puzzles
// finish far below this; hitting it means 'inconclusive', never a wrong count.
export const COUNT_WORK_BUDGET = 2000000;
