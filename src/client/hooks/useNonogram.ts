import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EMPTY,
  FILLED,
  UNKNOWN,
  solvePuzzle,
  solutionMatchesClues,
} from '../../shared/solver/index';
import type { PuzzleDef } from '../../shared/solver/index';
import type { InitResponse, LeaderEntry, SubmitResponse } from '../../shared/api';

export type CellAction = 'fill' | 'cross' | 'crossSoft';
export type Mode = 'fill' | 'cross';
export type SubmitState = 'idle' | 'submitting' | 'done' | 'login-required' | 'failed';

const HINTS_PER_DAY = 3;

function isWin(grid: number[], def: PuzzleDef): boolean {
  if (grid.some((v) => v === UNKNOWN)) return false;
  return solutionMatchesClues(Int8Array.from(grid), def);
}

export const useNonogram = () => {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState('');
  const [size, setSize] = useState(10);
  const [def, setDef] = useState<PuzzleDef | null>(null);
  const [username, setUsername] = useState('');
  const [loggedIn, setLoggedIn] = useState(false);
  const [streak, setStreak] = useState(0);
  const [bestMs, setBestMs] = useState<number | null>(null);
  const [leaders, setLeaders] = useState<LeaderEntry[]>([]);
  const [grid, setGrid] = useState<number[]>([]);
  const [mode, setMode] = useState<Mode>('fill');
  const [mistakes, setMistakes] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [running, setRunning] = useState(false);
  const [won, setWon] = useState(false);
  const [hintsLeft, setHintsLeft] = useState(HINTS_PER_DAY);
  const [flash, setFlash] = useState<{ index: number; key: number } | null>(null);
  const [submitState, setSubmitState] = useState<SubmitState>('idle');
  const [submitResult, setSubmitResult] = useState<SubmitResponse | null>(null);

  // The solution is derived locally from the clues (the solver runs in the
  // browser) so taps get instant right/wrong feedback and hints work. The
  // server re-verifies the final grid against its own solution on submit,
  // so a tampered client cannot fake a score.
  const solutionRef = useRef<Int8Array | null>(null);
  const movedRef = useRef(false);
  const elapsedRef = useRef(0);

  useEffect(() => {
    elapsedRef.current = elapsedMs;
  }, [elapsedMs]);

  const submitScore = useCallback(
    async (finalGrid: number[], finalMs: number, finalMistakes: number): Promise<void> => {
      if (!loggedIn) {
        setSubmitState('login-required');
        return;
      }
      setSubmitState('submitting');
      try {
        const res = await fetch('/api/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            elapsedMs: finalMs,
            mistakes: finalMistakes,
            grid: finalGrid,
          }),
        });
        if (res.status === 401) {
          setSubmitState('login-required');
          return;
        }
        if (!res.ok) {
          setSubmitState('failed');
          return;
        }
        const data: SubmitResponse = await res.json();
        setSubmitResult(data);
        setSubmitState('done');
        setStreak(data.streak);
        setLeaders(data.leaders);
        setBestMs(data.bestMs);
      } catch {
        setSubmitState('failed');
      }
    },
    [loggedIn],
  );

  const finish = useCallback(
    (nextGrid: number[]): void => {
      setWon(true);
      setRunning(false);
      void submitScore(nextGrid, elapsedRef.current, mistakes);
    },
    [submitScore, mistakes],
  );

  const load = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch('/api/init');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: InitResponse = await res.json();
      if (data.type !== 'init') throw new Error('Unexpected response');

      const solved = solvePuzzle(data.def);
      solutionRef.current =
        solved.status === 'solved' && solved.grid !== null ? solved.grid : null;

      setDate(data.date);
      setSize(data.size);
      setDef(data.def);
      setUsername(data.username);
      setLoggedIn(data.loggedIn);
      setStreak(data.streak);
      setBestMs(data.bestMs);
      setLeaders(data.leaders);
      setHintsLeft(HINTS_PER_DAY);
      setSubmitState('idle');
      setSubmitResult(null);
      setWon(false);
      setRunning(false);
      movedRef.current = false;

      const saved = data.saved;
      const savedValid =
        saved !== null &&
        saved.grid.length === data.size * data.size &&
        saved.grid.every((v) => v === UNKNOWN || v === EMPTY || v === FILLED);
      if (savedValid && saved !== null) {
        setGrid(saved.grid);
        setMistakes(saved.mistakes);
        setElapsedMs(saved.elapsedMs);
        movedRef.current = true;
        if (isWin(saved.grid, data.def)) {
          setWon(true);
        }
      } else {
        setGrid(new Array<number>(data.size * data.size).fill(UNKNOWN));
        setMistakes(0);
        setElapsedMs(0);
      }
      setPhase('ready');
    } catch (err) {
      console.error('Failed to load daily puzzle', err);
      setError(err instanceof Error ? err.message : 'Failed to load');
      setPhase('error');
    }
  }, []);

  // Initial load: fetching the daily puzzle on mount is a legitimate effect
  // — the state updates all happen after awaited network I/O, so there is no
  // cascading synchronous render. The rule cannot tell the updates are async,
  // so it is disabled for this one call.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Timer: ticks once a second while the game is running and not won.
  useEffect(() => {
    if (!running || won) return;
    const id = setInterval(() => {
      setElapsedMs((ms) => ms + 1000);
    }, 1000);
    return () => clearInterval(id);
  }, [running, won]);

  // Clear the mistake flash shortly after it shows.
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 700);
    return () => clearTimeout(id);
  }, [flash]);

  // Autosave progress (debounced) once the player has made a move.
  useEffect(() => {
    if (phase !== 'ready' || !loggedIn || won || !movedRef.current) return;
    const id = setTimeout(() => {
      void (async () => {
        try {
          await fetch('/api/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              grid,
              mistakes,
              elapsedMs: elapsedRef.current,
            }),
          });
        } catch {
          // Autosave is best-effort; a failed save never blocks play.
        }
      })();
    }, 800);
    return () => clearTimeout(id);
  }, [grid, mistakes, phase, loggedIn, won]);

  const actOnCell = useCallback(
    (index: number, action: CellAction): void => {
      if (phase !== 'ready' || won || !def) return;
      const current = grid[index]!;
      const solution = solutionRef.current;

      let next = current;
      let isMistake = false;
      if (action === 'fill') {
        if (current === FILLED) {
          next = EMPTY;
        } else if (solution && solution[index]! === EMPTY) {
          isMistake = true;
        } else {
          next = FILLED;
        }
      } else if (action === 'cross') {
        if (current === EMPTY) {
          next = UNKNOWN;
        } else if (solution && solution[index]! === FILLED) {
          isMistake = true;
        } else {
          next = EMPTY;
        }
      } else {
        // crossSoft (right-click): forgiving toggle, never a mistake.
        if (current === FILLED) return;
        next = current === EMPTY ? UNKNOWN : EMPTY;
      }

      if (isMistake) {
        setMistakes((m) => m + 1);
        setFlash({ index, key: Date.now() });
        return;
      }
      if (next === current) return;

      const nextGrid = [...grid];
      nextGrid[index] = next;
      movedRef.current = true;
      if (!running) setRunning(true);
      setGrid(nextGrid);
      if (isWin(nextGrid, def)) {
        finish(nextGrid);
      }
    },
    [phase, won, def, grid, running, finish],
  );

  const useHint = useCallback((): void => {
    if (phase !== 'ready' || won || !def || hintsLeft <= 0) return;
    const solution = solutionRef.current;
    if (!solution) return;
    const idx = grid.findIndex((v, i) => v !== FILLED && solution[i]! === FILLED);
    if (idx === -1) return;
    const nextGrid = [...grid];
    nextGrid[idx] = FILLED;
    movedRef.current = true;
    if (!running) setRunning(true);
    setHintsLeft((h) => h - 1);
    setGrid(nextGrid);
    if (isWin(nextGrid, def)) {
      finish(nextGrid);
    }
  }, [phase, won, def, grid, hintsLeft, running, finish]);

  const retrySubmit = useCallback((): void => {
    void submitScore(grid, elapsedRef.current, mistakes);
  }, [submitScore, grid, mistakes]);

  // Retry from the error screen: reset to loading first (an event handler,
  // not an effect, so the synchronous setState calls are fine here).
  const retry = useCallback((): void => {
    setPhase('loading');
    setError(null);
    void load();
  }, [load]);

  return {
    phase,
    error,
    date,
    size,
    def,
    username,
    loggedIn,
    streak,
    bestMs,
    leaders,
    grid,
    mode,
    setMode,
    mistakes,
    elapsedMs,
    running,
    won,
    hintsLeft,
    flash,
    submitState,
    submitResult,
    actOnCell,
    useHint,
    retry,
    retrySubmit,
  } as const;
};
