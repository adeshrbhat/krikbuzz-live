import type { Ball } from './cricket.ts';

type Delivery = Omit<Ball, 'cycle' | 'seq'>;

export function formatDelivery(ball: Delivery) {
  const events: string[] = [];
  if (ball.wicketType && ball.playerOut) events.push(`${ball.playerOut} out (${ball.wicketType.replaceAll('-', ' ')})`);
  if (ball.batRuns) events.push(`${ball.batRuns} ${ball.batRuns === 1 ? 'run' : 'runs'} off the bat`);
  if (ball.extraRuns) {
    const label = ball.extraType?.replaceAll('-', ' ');
    events.push(`${ball.extraRuns} ${ball.extraRuns === 1 ? 'extra' : 'extras'}${label ? ` (${label})` : ''}`);
  }
  return events.join(', ') || 'Dot ball';
}

export function commentaryChoices(ball: Delivery) {
  const result = formatDelivery(ball);
  return [
    `${ball.bowler} to ${ball.batter}: ${result}.`,
    `${result[0].toUpperCase()}${result.slice(1)}. ${ball.bowler} bowled to ${ball.batter}.`,
  ];
}

export function templateCommentary(ball: Delivery) {
  return commentaryChoices(ball)[0];
}
