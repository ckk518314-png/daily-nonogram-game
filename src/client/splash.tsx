import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { dailySizeForDate, formatDateLabel, todayUtcString } from '../shared/format';

const HEART: number[][] = [
  [0, 1, 0, 1, 0],
  [1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1],
  [0, 1, 1, 1, 0],
  [0, 0, 1, 0, 0],
];

export const Splash = () => {
  const today = todayUtcString();
  const size = dailySizeForDate(today);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white px-4 py-4 dark:bg-gray-900">
      <div className="grid grid-cols-5 gap-0.5" aria-hidden="true">
        {HEART.flat().map((v, i) => (
          <div
            key={i}
            className={
              v
                ? 'h-3 w-3 rounded-[2px] bg-indigo-600 dark:bg-indigo-500'
                : 'h-3 w-3 rounded-[2px] bg-slate-200 dark:bg-slate-700'
            }
          />
        ))}
      </div>
      <h1 className="text-center text-2xl font-bold text-gray-900 dark:text-white">
        Daily Nonogram
      </h1>
      <p className="text-center text-sm text-gray-600 dark:text-gray-300">
        {formatDateLabel(today)} · {size}×{size} · A new picture puzzle every day
      </p>
      <p className="max-w-[300px] text-center text-sm text-gray-500 dark:text-gray-400">
        Fill in cells using the row and column numbers to reveal today&apos;s hidden picture.
      </p>
      <button
        type="button"
        className="cursor-pointer rounded-full bg-[#d93900] px-5 py-2 text-white transition-colors hover:bg-[#c23300] dark:bg-orange-600 dark:hover:bg-orange-700"
        onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
      >
        Tap to play
      </button>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>,
);
