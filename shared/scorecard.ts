import type { Ball, InningsScore, Scorecard, WicketType } from './cricket.ts';

const bowlerWickets = new Set<WicketType>(['bowled', 'caught', 'lbw', 'stumped', 'hit-wicket']);

export function computeScorecard(balls: readonly Ball[]): Scorecard {
  const cycle = balls.at(-1)?.cycle ?? 1;
  const innings: InningsScore[] = [];

  for (const number of [1, 2] as const) {
    const deliveries = balls.filter((ball) => ball.cycle === cycle && ball.innings === number);
    if (!deliveries.length) continue;

    const score: InningsScore = {
      innings: number,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      runRate: 0,
      extras: { total: 0, wide: 0, 'no-ball': 0, bye: 0, 'leg-bye': 0, penalty: 0 },
      batters: [],
      bowlers: [],
    };
    const batters = new Map<string, InningsScore['batters'][number]>();
    const bowlers = new Map<string, InningsScore['bowlers'][number]>();

    function batterScore(name: string) {
      const batter = batters.get(name) ?? { name, runs: 0, balls: 0, dismissal: null };
      batters.set(name, batter);
      return batter;
    }

    for (const ball of deliveries) {
      const wide = ball.extraType === 'wide';
      const noBall = !ball.legal &&
        (ball.extraType === 'no-ball' || ball.extraType === 'bye' || ball.extraType === 'leg-bye');
      const noBallPenalty = Number(noBall);
      const batter = batterScore(ball.batter);
      const bowler = bowlers.get(ball.bowler) ?? { name: ball.bowler, runs: 0, legalBalls: 0, wickets: 0 };
      bowlers.set(ball.bowler, bowler);

      score.runs += ball.batRuns + ball.extraRuns;
      score.legalBalls += Number(ball.legal);
      score.extras.total += ball.extraRuns;
      score.extras['no-ball'] += noBallPenalty;
      if (ball.extraType && ball.extraType !== 'no-ball') {
        score.extras[ball.extraType] += ball.extraRuns - noBallPenalty;
      }

      batter.runs += ball.batRuns;
      batter.balls += Number(ball.legal || noBall);
      bowler.runs += ball.batRuns + (wide ? ball.extraRuns : noBallPenalty);
      bowler.legalBalls += Number(ball.legal);

      if (ball.wicketType && ball.playerOut) {
        score.wickets++;
        batterScore(ball.playerOut).dismissal = ball.wicketType;
        if (bowlerWickets.has(ball.wicketType)) bowler.wickets++;
      }
    }

    score.overs = `${Math.floor(score.legalBalls / 6)}.${score.legalBalls % 6}`;
    score.runRate = score.legalBalls ? score.runs * 6 / score.legalBalls : 0;
    score.batters = [...batters.values()];
    score.bowlers = [...bowlers.values()];
    innings.push(score);
  }

  const target = innings.length === 2 ? innings[0].runs + 1 : null;
  return { cycle, target, innings };
}
