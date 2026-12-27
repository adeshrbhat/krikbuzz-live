export type ExtraType = 'wide' | 'no-ball' | 'bye' | 'leg-bye' | 'penalty';
export type WicketType =
  | 'bowled' | 'caught' | 'lbw' | 'stumped' | 'hit-wicket' | 'run-out'
  | 'retired-out' | 'timed-out' | 'obstructing-field' | 'hit-ball-twice';

export type Ball = {
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  delivery: number;
  legal: boolean;
  batter: string;
  bowler: string;
  batRuns: number;
  extraRuns: number;
  extraType: ExtraType | null;
  wicketType: WicketType | null;
  playerOut: string | null;
};

export type BallWithCommentary = Ball & { commentary?: string };
export type BallMessage = BallWithCommentary & { type: 'ball'; sentAt: number };
export type CommentaryMessage = { type: 'commentary'; matchId: string; seq: number; line: string };

export type Scorecard = {
  cycle: number;
  target: number | null;
  innings: InningsScore[];
};

export type InningsScore = {
  innings: Ball['innings'];
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: Record<ExtraType | 'total', number>;
  batters: BatterScore[];
  bowlers: BowlerScore[];
};

type BatterScore = { name: string; runs: number; balls: number; dismissal: WicketType | null };
type BowlerScore = { name: string; runs: number; legalBalls: number; wickets: number };

type Match = {
  id: string;
  homeTeam: string;
  awayTeam: string;
  status: string;
  cycleStartSeq: number;
  lastSeq: number;
  scorecard: Scorecard;
};

export type MatchesResponse = { matches: Match[] };
export type BallsResponse = { balls: BallWithCommentary[] };
