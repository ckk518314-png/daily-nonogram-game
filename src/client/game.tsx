import './index.css';

import type { CSSProperties } from 'react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { EMPTY, FILLED } from '../shared/solver/index';
import type { PuzzleDef } from '../shared/solver/index';
import { formatDateLabel, formatMs } from '../shared/format';
import { useNonogram } from './hooks/useNonogram';

type BoardProps = {
  def: PuzzleDef;
  size: number;
  grid: number[];
  flash: { index: number; key: number } | null;
  onCell: (index: number) => void;
  onCellContext: (index: number) => void;
};

const Board = ({ def, size, grid, flash, onCell, onCellContext }: BoardProps) => {
  const maxRowClue = Math.max(...def.rowClues.map((c) => c.length));
  const maxColClue = Math.max(...def.colClues.map((c) => c.length));
  const cellPx = size <= 10 ? 28 : 20;
  const cols = maxRowClue + size;
  const rows = maxColClue + size;
  const cells = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = `${r}-${c}`;
      if (r < maxColClue && c < maxRowClue) {
        cells.push(<div key={key} />);
        continue;
      }
      if (r < maxColClue) {
        const col = c - maxRowClue;
        const clue = def.colClues[col]!;
        const idx = r - (maxColClue - clue.length);
        cells.push(
          <div
            key={key}
            className="flex items-center justify-center text-xs font-semibold text-slate-500 dark:text-slate-400"
          >
            {idx >= 0 ? clue[idx] : ''}
          </div>,
        );
        continue;
      }
      if (c < maxRowClue) {
        const row = r - maxColClue;
        const clue = def.rowClues[row]!;
        const idx = c - (maxRowClue - clue.length);
        cells.push(
          <div
            key={key}
            className="flex items-center justify-end pr-1 text-xs font-semibold text-slate-500 dark:text-slate-400"
          >
            {idx >= 0 ? clue[idx] : ''}
          </div>,
        );
        continue;
      }
      const br = r - maxColClue;
      const bc = c - maxRowClue;
      const index = br * size + bc;
      const value = grid[index]!;
      const isFlash = flash !== null && flash.index === index;
      const style: CSSProperties = {};
      if ((bc + 1) % 5 === 0 && bc < size - 1) style.borderRightWidth = 2;
      if ((br + 1) % 5 === 0 && br < size - 1) style.borderBottomWidth = 2;
      const filled = value === FILLED;
      const crossed = value === EMPTY;
      cells.push(
        <button
          key={key}
          type="button"
          aria-label={`Row ${br + 1}, column ${bc + 1}`}
          className={`flex items-center justify-center border border-slate-300 text-lg leading-none select-none touch-manipulation dark:border-slate-600 ${
            isFlash
              ? 'bg-red-400 dark:bg-red-500'
              : filled
                ? 'border-indigo-600 bg-indigo-600 dark:border-indigo-500 dark:bg-indigo-500'
                : crossed
                  ? 'bg-slate-50 text-slate-400 dark:bg-slate-900 dark:text-slate-500'
                  : 'bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700'
          }`}
          style={style}
          onClick={() => onCell(index)}
          onContextMenu={(e) => {
            e.preventDefault();
            onCellContext(index);
          }}
        >
          {crossed ? '×' : ''}
        </button>,
      );
    }
  }

  return (
    <div
      className="grid"
      style={{
        gridTemplateColumns: `repeat(${cols}, ${cellPx}px)`,
        gridTemplateRows: `repeat(${rows}, ${cellPx}px)`,
      }}
    >
      {cells}
    </div>
  );
};

export const App = () => {
  const game = useNonogram();

  if (game.phase === 'loading') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-white dark:bg-gray-900">
        <p className="text-base text-gray-600 dark:text-gray-300">Loading today&apos;s puzzle…</p>
      </div>
    );
  }

  if (game.phase === 'error' || !game.def) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-white px-4 dark:bg-gray-900">
        <p className="text-center text-base text-gray-900 dark:text-gray-100">
          Couldn&apos;t load today&apos;s puzzle{game.error ? `: ${game.error}` : '.'}
        </p>
        <button
          type="button"
          className="cursor-pointer rounded-full bg-[#d93900] px-4 py-2 text-white transition-colors hover:bg-[#c23300]"
          onClick={() => void game.retry()}
        >
          Try again
        </button>
      </div>
    );
  }

  const def = game.def;
  const topLeaders = game.leaders.slice(0, 5);

  return (
    <div className="flex min-h-screen flex-col items-center bg-white px-3 py-4 dark:bg-gray-900">
      <div className="flex w-full max-w-[560px] flex-col items-center gap-3">
        <div className="flex flex-col items-center gap-1">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Daily Nonogram</h1>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {formatDateLabel(game.date)} · {game.size}×{game.size}
            {game.streak > 0 ? ` · Streak: ${game.streak} day${game.streak === 1 ? '' : 's'}` : ''}
          </p>
          <p className="text-center text-xs text-gray-500 dark:text-gray-400">
            Numbers show how many filled cells are in each row and column. Fill the grid to
            reveal today&apos;s picture.
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center justify-center gap-2">
          <span className="rounded-full bg-slate-100 px-3 py-1 font-mono text-sm text-gray-900 dark:bg-slate-800 dark:text-white">
            {formatMs(game.elapsedMs)}
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-gray-900 dark:bg-slate-800 dark:text-white">
            Mistakes: {game.mistakes}
          </span>
          <div className="flex overflow-hidden rounded-full border border-slate-300 dark:border-slate-600">
            <button
              type="button"
              className={`cursor-pointer px-3 py-1 text-sm ${
                game.mode === 'fill'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-gray-900 dark:bg-slate-800 dark:text-white'
              }`}
              onClick={() => game.setMode('fill')}
            >
              Fill
            </button>
            <button
              type="button"
              className={`cursor-pointer px-3 py-1 text-sm ${
                game.mode === 'cross'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-gray-900 dark:bg-slate-800 dark:text-white'
              }`}
              onClick={() => game.setMode('cross')}
            >
              Cross
            </button>
          </div>
          <button
            type="button"
            className="cursor-pointer rounded-full bg-slate-100 px-3 py-1 text-sm text-gray-900 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-800 dark:text-white"
            disabled={game.hintsLeft <= 0 || game.won}
            onClick={() => game.useHint()}
          >
            Hint ({game.hintsLeft})
          </button>
        </div>

        <div className="w-full overflow-x-auto">
          <div className="flex justify-center">
            <Board
              def={def}
              size={game.size}
              grid={game.grid}
              flash={game.flash}
              onCell={(index) => game.actOnCell(index, game.mode)}
              onCellContext={(index) => game.actOnCell(index, 'crossSoft')}
            />
          </div>
        </div>

        {!game.running && !game.won && game.elapsedMs === 0 && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Tap a cell to start the timer. Right-click crosses a cell.
          </p>
        )}

        {game.won && (
          <div className="flex w-full flex-col items-center gap-2 rounded-xl bg-indigo-50 p-4 dark:bg-indigo-950">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Picture revealed!</h2>
            <p className="text-sm text-gray-700 dark:text-gray-200">
              Time: {formatMs(game.elapsedMs)} · Mistakes: {game.mistakes} · Streak:{' '}
              {game.submitResult ? game.submitResult.streak : game.streak} day
              {(game.submitResult ? game.submitResult.streak : game.streak) === 1 ? '' : 's'}
            </p>
            {game.submitState === 'submitting' && (
              <p className="text-sm text-gray-600 dark:text-gray-300">Saving your score…</p>
            )}
            {game.submitState === 'done' && game.submitResult && (
              <p className="text-sm font-semibold text-indigo-700 dark:text-indigo-300">
                {game.submitResult.isNewBest
                  ? 'New best time!'
                  : `Best today: ${formatMs(game.submitResult.bestMs)}`}
              </p>
            )}
            {game.submitState === 'login-required' && (
              <p className="text-center text-sm text-gray-600 dark:text-gray-300">
                Log in to Reddit to save your score and keep your streak.
              </p>
            )}
            {(game.submitState === 'failed' || game.submitState === 'idle') && (
              <button
                type="button"
                className="cursor-pointer rounded-full bg-indigo-600 px-4 py-2 text-sm text-white transition-colors hover:bg-indigo-700"
                onClick={() => game.retrySubmit()}
              >
                Save score
              </button>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Come back tomorrow for a new puzzle.
            </p>
          </div>
        )}

        <div className="flex w-full flex-col gap-1">
          <h2 className="text-sm font-bold text-gray-900 dark:text-white">
            Today&apos;s fastest
          </h2>
          {topLeaders.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              No finishes yet today — be the first!
            </p>
          ) : (
            <ol className="flex flex-col gap-1">
              {topLeaders.map((entry, i) => (
                <li
                  key={`${entry.username}-${i}`}
                  className="flex justify-between text-sm text-gray-700 dark:text-gray-200"
                >
                  <span>
                    {i + 1}. {entry.username}
                    {entry.username === game.username ? ' (you)' : ''}
                  </span>
                  <span className="font-mono">{formatMs(entry.ms)}</span>
                </li>
              ))}
            </ol>
          )}
          {game.bestMs !== null && !game.won && (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Your best today: {formatMs(game.bestMs)}
            </p>
          )}
        </div>

        <p className="text-center text-xs text-gray-400 dark:text-gray-500">
          A new puzzle every day · 10×10 on weekdays, 15×15 on weekends
        </p>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
