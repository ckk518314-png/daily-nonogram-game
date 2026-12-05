# Daily Nonogram

A new picture-logic puzzle every day, right here on Reddit. Fill in cells
using the row and column numbers to reveal the day's hidden picture.

## How to play

- Each row and column has numbers. A number tells you how many filled cells
  sit together in a block in that line, in order. `3 1` means a block of 3,
  then at least one empty cell, then a block of 1.
- Tap a cell to fill it. Switch to **Cross** mode (or right-click) to mark
  cells you know are empty.
- A wrong fill or cross counts as a mistake — the cell flashes red and stays
  as it was. You have **3 hints** per day; a hint fills one correct cell.
- Fill every cell correctly and the picture is revealed. Your time, mistakes,
  and streak are recorded.

## The daily puzzle

- A new puzzle posts every day at midnight UTC.
- **10×10 on weekdays, 15×15 on Saturdays and Sundays.**
- Everyone gets the same puzzle on the same day. Your progress is saved, so
  you can leave and come back to the same post.
- Puzzles are generated with a seeded generator and verified to have exactly
  one solution that can be found by logic alone — no guessing required.

## Scoring, streaks, and leaderboards

- Finish the puzzle to record your time. Only your best time of the day
  counts, and only logged-in players appear on the leaderboard.
- Solve on consecutive days to build a streak. Missing a day resets it to 1
  on your next solve.
- The leaderboard on each post shows the day's 10 fastest solvers.

## For moderators

- The app creates one post per day automatically (midnight UTC) and one post
  when installed. Moderators can also create today's post from the subreddit
  menu: **Create a new post**. A day is never posted twice.
- Posts are created by the app account and stay private to the subreddit
  unless you share them. Nothing in the app links anywhere outside Reddit.
- Player data (progress, best times, streaks, leaderboard names) lives in
  the app's own Redis store, scoped to this subreddit's installation.
- No purchases, no ads, no personal data collection beyond a Reddit username
  for the leaderboard.

## Built with

- [Devvit](https://developers.reddit.com/) web (React 19, Hono, Redis)
- A deterministic nonogram engine: seeded puzzle generation, exact line
  solving, unique-solution verification, and hint support. The engine is a
  port of the author's own nonogram solver, adapted for daily play.
