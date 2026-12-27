import { z } from 'zod';
import type { Ball, InningsScore } from '../shared/cricket.ts';
import { computeScorecard } from '../shared/scorecard.ts';
import type { Llm } from './llm.ts';

type MatchData = { homeTeam: string; awayTeam: string; balls: readonly Ball[] | null };
type PlayerKind = 'batting' | 'bowling' | 'figures';

const unsupported = 'That question cannot be answered from the current demo match data. Try asking about the score, run rate, players, last over, extras, or target.';
const knownQuestions = [
  ['score', /^(?:(?:current |live |match |team )?score(?:card)?|what (?:is|was) the (?:(?:current|live|match) )?score|how many runs (?:have been scored|has the team scored))$/],
  ['topScorer', /^(?:(?:top|leading|highest) (?:run )?scorer|who (?:is|was) the (?:top|leading|highest) (?:run )?scorer|who (?:has )?(?:scored|made) (?:the )?most runs|who has (?:the )?most runs)$/],
  ['topWicketTaker', /^(?:(?:top|leading) wicket taker|who (?:is|was) the (?:top|leading) wicket taker|who (?:has )?(?:taken|took) (?:the )?most wickets|who has (?:the )?most wickets)$/],
  ['runRate', /^(?:run rate|current run rate|what is the (?:current )?run rate)$/],
  ['lastOver', /^(?:(?:last|latest) over|what happened in the (?:last|latest) over|how many runs (?:were scored )?in the last over)$/],
  ['extras', /^(?:extras(?: breakdown)?|how many extras(?: (?:were|have been) (?:conceded|bowled))?|what (?:are|were) the extras)$/],
  ['target', /^(?:(?:chase |chasing |winning )?target|what is the (?:(?:chase|chasing|winning) )?target)$/],
] as const;

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replaceAll('’', "'").replace(/[-\s]+/g, ' ').trim();
}

function parseQuestion(question: string, teams: string[]) {
  let text = normalize(question).replace(/[?!.]+$/, '').replace(/^please | please$/g, '')
    .replace(/^what's /, 'what is ').replace(/^(?:show me|give me|tell me) /, '')
    .replace(/ (?:so far|right now)$/, '');
  const scopes = ['demo', 'demo match', 'the demo match', 'this match', 'the current match', 'this cycle',
    `${normalize(teams[0])} vs ${normalize(teams[1])}`];
  for (const scope of scopes) {
    const suffix = [' in ', ' for ', ' of '].find((joiner) => text.endsWith(joiner + scope));
    if (suffix) text = text.slice(0, -(suffix.length + scope.length));
  }

  const section = text.match(/ (?:in|for|of) (?:the )?(first innings|second innings|innings [12])$/);
  const innings = section ? (/first|1/.test(section[1]) ? 1 : 2) : undefined;
  if (section) text = text.slice(0, section.index);

  text = text.replace(/^the /, '');
  const simple = knownQuestions.find(([, pattern]) => pattern.test(text));
  if (simple) return { kind: simple[0], innings } as const;

  const player = text.match(/^(?:(batting|bowling) )?(?:figures|stats) (?:for|of) (.+)$/);
  const possession = text.match(/^(.+?)(?:'s)? (batting|bowling) (?:figures|stats)$/);
  const batting = text.match(/^how many runs (?:did (.+) score|has (.+) scored)$/);
  const bowling = text.match(/^how many wickets (?:did (.+) take|has (.+) taken)$/);
  const doing = text.match(/^how is (.+) doing$/);
  if (player) return { kind: 'player', figures: (player[1] ?? 'figures') as PlayerKind, name: player[2], innings } as const;
  if (possession) return { kind: 'player', figures: possession[2] as PlayerKind, name: possession[1], innings } as const;
  if (batting) return { kind: 'player', figures: 'batting', name: batting[1] ?? batting[2], innings } as const;
  if (bowling) return { kind: 'player', figures: 'bowling', name: bowling[1] ?? bowling[2], innings } as const;
  if (doing) return { kind: 'player', figures: 'figures', name: doing[1], innings } as const;
}

function leaderFigures(players: { name: string; value: number }[], unit: string) {
  const max = Math.max(0, ...players.map(({ value }) => value));
  if (!max) return [unit === 'runs' ? 'No batter has scored yet.' : 'No wickets have been credited to a bowler yet.'];
  const leaders = players.filter(({ value }) => value === max).map(({ name }) => name).sort();
  const names = leaders.length > 1 ? `${leaders.slice(0, -1).join(', ')} and ${leaders.at(-1)}` : leaders[0];
  const count = `${max} ${max === 1 ? unit.slice(0, -1) : unit}`;
  return leaders.length > 1
    ? [`${names} share the lead with ${count} each.`, `The leaders are ${names}, with ${count} each.`]
    : [`${names} leads with ${count}.`, `The current leader is ${names} with ${count}.`];
}

function playerFigures(innings: InningsScore[], name: string, kind: PlayerKind) {
  const batters = innings.flatMap((score) => score.batters);
  const bowlers = innings.flatMap((score) => score.bowlers);
  const names = [...new Set([...batters, ...bowlers].map((player) => player.name))];
  const lastNames = names.filter((candidate) => normalize(candidate.split(' ').at(-1)!) === name);
  const recordedName = names.find((candidate) => normalize(candidate) === name) ?? (lastNames.length === 1 ? lastNames[0] : undefined);
  if (!recordedName) return [unsupported];

  const batter = kind !== 'bowling' && batters.find((player) => player.name === recordedName);
  const bowler = kind !== 'batting' && bowlers.find((player) => player.name === recordedName);
  const batting = batter ? `${recordedName} scored ${batter.runs} runs from ${batter.balls} balls.` : '';
  const overs = bowler ? `${Math.floor(bowler.legalBalls / 6)}.${bowler.legalBalls % 6}` : '';
  const bowling = bowler ? `${recordedName} took ${bowler.wickets} ${bowler.wickets === 1 ? 'wicket' : 'wickets'} for ${bowler.runs} runs in ${overs} overs.` : '';
  const figures = [batting, bowling].filter(Boolean).join(' ');
  return figures ? [figures, `Figures for ${recordedName}. ${figures}`] : [`No ${kind === 'figures' ? 'player' : kind} figures are available for ${recordedName} yet.`];
}

export function buildAnswerChoices(question: string, match: MatchData): string[] {
  const teams = [match.homeTeam, match.awayTeam];
  const intent = parseQuestion(question, teams);
  if (!intent) return [unsupported];

  const balls = match.balls ?? [];
  const latest = balls.at(-1);
  if (!latest) return ['The current demo cycle has no recorded deliveries yet.'];
  const cycleBalls = balls.filter((ball) => ball.cycle === latest.cycle);
  const scorecard = computeScorecard(cycleBalls);
  const selected = scorecard.innings.filter((score) => !intent.innings || score.innings === intent.innings);
  const active = selected.at(-1);
  if (!active) return ['That innings has no recorded deliveries yet.'];
  const team = teams[active.innings - 1];

  switch (intent.kind) {
    case 'score':
      return [
        selected.map((score) => `${teams[score.innings - 1]} are ${score.runs}/${score.wickets} after ${score.overs} overs.`).join(' '),
        selected.map((score) => `After ${score.overs} overs, ${teams[score.innings - 1]} have ${score.runs} runs for ${score.wickets} wickets.`).join(' '),
      ];
    case 'topScorer':
      return leaderFigures(selected.flatMap(({ batters }) => batters.map(({ name, runs }) => ({ name, value: runs }))), 'runs');
    case 'topWicketTaker':
      return leaderFigures(selected.flatMap(({ bowlers }) => bowlers.map(({ name, wickets }) => ({ name, value: wickets }))), 'wickets');
    case 'runRate': {
      const rate = active.runRate.toFixed(2);
      return [`${team}'s run rate is ${rate} runs per over.`, `${team} are scoring at ${rate} runs per over.`];
    }
    case 'lastOver': {
      const deliveries = cycleBalls.filter((ball) => ball.innings === active.innings);
      const over = deliveries.at(-1)!.over;
      const last = deliveries.filter((ball) => ball.over === over);
      const runs = last.reduce((sum, ball) => sum + ball.batRuns + ball.extraRuns, 0);
      const wickets = last.filter((ball) => ball.playerOut && ball.wicketType).length;
      return [
        `The latest over is innings ${active.innings}, over ${over}. It has ${runs} runs and ${wickets} wickets so far.`,
        `In over ${over} of innings ${active.innings}, the score is ${runs} runs and ${wickets} wickets so far.`,
      ];
    }
    case 'extras': {
      const { total, wide, 'no-ball': noBall, bye, 'leg-bye': legBye, penalty } = active.extras;
      const breakdown = `${wide} from wides, ${noBall} from no-balls, ${bye} from byes, ${legBye} from leg byes, and ${penalty} penalty runs`;
      return [`${team} have ${total} extras, with ${breakdown}.`, `The extras total for ${team} is ${total}, with ${breakdown}.`];
    }
    case 'target': {
      const [first] = scorecard.innings;
      const target = scorecard.target ?? (first.wickets === 10 || first.legalBalls === 120 ? first.runs + 1 : null);
      return target === null ? ['The chase target will be set when the first innings ends.']
        : [`${match.awayTeam}'s target is ${target} runs.`, `${match.awayTeam} are chasing a target of ${target} runs.`];
    }
    case 'player':
      return playerFigures(selected, intent.name, intent.figures);
  }
}

export async function answerQuestion(question: string, match: MatchData, llm?: Llm) {
  const answers = buildAnswerChoices(question, match);
  if (answers.length === 1 || !llm) return answers[0];
  const output = z.object({ answer: z.string() }).refine(({ answer }) => answers.includes(answer));
  const result = await llm(
    'Phrase the cricket answer by selecting and copying the clearest of the verified phrasings. Use only the supplied facts and preserve every detail. Reply with JSON only, as {"answer":"..."}.',
    JSON.stringify(answers), output, 3_000,
  );
  return result?.answer ?? answers[0];
}
