import type { PuzzleDef } from './solver/index';

export type LeaderEntry = {
  username: string;
  ms: number;
};

export type SavedProgress = {
  grid: number[];
  mistakes: number;
  elapsedMs: number;
};

export type InitResponse = {
  type: 'init';
  postId: string;
  date: string;
  size: number;
  def: PuzzleDef;
  username: string;
  loggedIn: boolean;
  saved: SavedProgress | null;
  bestMs: number | null;
  streak: number;
  leaders: LeaderEntry[];
};

export type SubmitRequest = {
  elapsedMs: number;
  mistakes: number;
  grid: number[];
};

export type SubmitResponse = {
  type: 'submit';
  ok: boolean;
  isNewBest: boolean;
  bestMs: number;
  streak: number;
  leaders: LeaderEntry[];
};

export type SaveRequest = {
  grid: number[];
  mistakes: number;
  elapsedMs: number;
};

export type SaveResponse = {
  type: 'save';
  ok: boolean;
};

export type ErrorResponse = {
  status: 'error';
  message: string;
};
