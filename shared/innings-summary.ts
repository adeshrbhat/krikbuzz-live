import type { InningsScore } from './cricket.ts';

export type InningsSummary = {
  cycle: number;
  innings: InningsScore['innings'];
  team: string;
  highlights: [string, string, string];
};

export type InningsSummaryResponse = { summary: InningsSummary | null };

export function inningsComplete(score: InningsScore, target: number | null) {
  return score.wickets >= 10 || score.legalBalls >= 120 ||
    (score.innings === 2 && target !== null && score.runs >= target);
}
