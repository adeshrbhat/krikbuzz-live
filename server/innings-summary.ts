import { z } from 'zod';
import type { Ball } from '../shared/cricket.ts';
import { inningsComplete } from '../shared/innings-summary.ts';
import type { InningsSummary } from '../shared/innings-summary.ts';
import { computeScorecard } from '../shared/scorecard.ts';
import type { Llm } from './llm.ts';

type MatchData = { homeTeam: string; awayTeam: string; balls: Ball[] | null };
type Highlights = InningsSummary['highlights'];

function completedInnings(match: MatchData) {
  const balls = match.balls ?? [];
  const cycle = balls.at(-1)?.cycle;
  if (cycle === undefined) return null;

  for (const candidate of [cycle, cycle - 1]) {
    const scorecard = computeScorecard(balls.filter((ball) => ball.cycle === candidate));
    const score = scorecard.innings.findLast((innings) => inningsComplete(innings, scorecard.target));
    if (!score) continue;

    const team = score.innings === 1 ? match.homeTeam : match.awayTeam;
    const batter = [...score.batters].sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name))[0];
    const bowler = score.bowlers.filter((player) => player.wickets > 0)
      .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || a.name.localeCompare(b.name))[0];
    const batting = `${batter.name} scored a team-high ${batter.runs} runs from ${batter.balls} balls.`;
    const bowling = bowler
      ? `${bowler.name} took ${bowler.wickets} ${bowler.wickets === 1 ? 'wicket' : 'wickets'} for ${bowler.runs} runs.`
      : `The innings included ${score.extras.total} ${score.extras.total === 1 ? 'extra' : 'extras'}.`;
    const choices: [Highlights, Highlights] = [
      [`${team} finished on ${score.runs}/${score.wickets} in ${score.overs} overs.`, batting, bowling],
      [`After ${score.overs} overs, ${team} had ${score.runs} runs for ${score.wickets} wickets.`, bowling, batting],
    ];
    return { cycle: candidate, innings: score.innings, team, choices };
  }
  return null;
}

export function createInningsSummary(llm?: Llm) {
  const cache = new Map<InningsSummary['innings'], { facts: string; highlights: Promise<Highlights> }>();

  return async function summarize(match: MatchData): Promise<InningsSummary | null> {
    const completed = completedInnings(match);
    if (!completed) return null;

    const { cycle, innings, team, choices } = completed;
    const facts = JSON.stringify(choices);
    let entry = cache.get(innings);
    if (entry?.facts !== facts) {
      const output = z.object({ highlights: z.tuple([z.string(), z.string(), z.string()]) })
        .refine(({ highlights }) => choices.some((choice) => choice.every((line, index) => line === highlights[index])));
      const highlights = llm?.(
        'Select one complete set of three verified cricket highlights. Copy each line exactly, in its supplied order. Respond with JSON only, as {"highlights":["line","line","line"]}.',
        facts, output, 3_000, 512,
      ).then((result) => result?.highlights ?? choices[0], () => choices[0]) ?? Promise.resolve(choices[0]);
      entry = { facts, highlights };
      cache.set(innings, entry);
    }

    return { cycle, innings, team, highlights: await entry.highlights };
  };
}
