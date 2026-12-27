import type { Ball, ExtraType, WicketType } from '../shared/cricket.ts';

type Delivery = Omit<Ball, 'seq' | 'cycle'>;
type BallPosition = Pick<Ball, 'seq' | 'cycle' | 'innings' | 'over' | 'delivery'>;

const teams = [
  ['Nalin Vora', 'Ishan Tej', 'Kiran Dey', 'Ravi Mistry', 'Pavan Sen', 'Aren Kavi',
    'Neel Batra', 'Jai Sarin', 'Tapan Suri', 'Rishi Datta', 'Ojas Bedi'],
  ['Sahil Noor', 'Kabir Saran', 'Dev Vaid', 'Mihir Seth', 'Arin Vale', 'Avi Rao',
    'Veer Bahl', 'Nikhil Varma', 'Tara Nash', 'Reyan Basu', 'Milan Ray'],
];

function buildMatch(seed: number): Delivery[] {
  const deliveries: Delivery[] = [];
  let target = Infinity;

  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }

  for (const innings of [1, 2] as const) {
    const batting = teams[innings - 1];
    const bowling = teams[2 - innings];
    let striker = 0;
    let nonStriker = 1;
    let runs = 0;
    let wickets = 0;
    let legalBalls = 0;
    let delivery = 1;
    let freeHit = false;

    while (legalBalls < 120 && wickets < 10 && runs < target) {
      const over = Math.floor(legalBalls / 6) + 1;
      const ballRoll = random();
      const shot = random();
      let batRuns = 0;
      let extraRuns = 0;
      let extraType: ExtraType | null = null;
      let wicketType: WicketType | null = null;

      if (ballRoll < 0.035) {
        extraType = 'wide';
        extraRuns = shot < 0.2 ? 2 : 1;
      } else if (ballRoll < 0.06) {
        extraType = 'no-ball';
        extraRuns = 1;
        batRuns = shot < 0.25 ? 4 : shot < 0.6 ? 1 : 0;
      } else if (ballRoll < 0.085) {
        extraType = shot < 0.5 ? 'bye' : 'leg-bye';
        extraRuns = 1;
      } else if (ballRoll < (innings === 1 ? 0.16 : 0.135) && (!freeHit || shot < 0.12)) {
        wicketType = shot < 0.12 ? 'run-out' : shot < 0.4 ? 'bowled' : shot < 0.85 ? 'caught' : 'lbw';
      } else {
        batRuns = shot < 0.36 ? 0 : shot < 0.74 ? 1 : shot < 0.85 ? 2 : shot < 0.96 ? 4 : 6;
      }

      if (target - runs === 1) {
        if (extraType === 'no-ball') batRuns = 0;
        if (extraType === 'wide') extraRuns = 1;
        if (batRuns === 2) batRuns = 1;
      }

      const legal = extraType !== 'wide' && extraType !== 'no-ball';
      const batter = batting[striker];
      deliveries.push({
        innings, over, delivery, legal, batter, bowler: bowling[6 + (over - 1) % 5],
        batRuns, extraRuns, extraType, wicketType, playerOut: wicketType ? batter : null,
      });

      runs += batRuns + extraRuns;
      if (wicketType) {
        wickets++;
        striker = wickets + 1;
      }
      const completedRuns = batRuns + extraRuns - Number(!legal);
      if (completedRuns % 2 === 1) [striker, nonStriker] = [nonStriker, striker];

      legalBalls += Number(legal);
      delivery++;
      if (legal && legalBalls % 6 === 0) {
        [striker, nonStriker] = [nonStriker, striker];
        delivery = 1;
      }
      freeHit = extraType === 'no-ball' || (freeHit && !legal);
    }

    target = runs + 1;
  }
  return deliveries;
}

export const demoDeliveries: readonly Delivery[] = buildMatch(188);

export function nextDemoBall(previous: BallPosition | undefined): Ball {
  if (!previous) return { ...demoDeliveries[0], seq: 1, cycle: 1 };

  const index = demoDeliveries.findIndex((ball) =>
    ball.innings === previous.innings && ball.over === previous.over && ball.delivery === previous.delivery);
  if (index === -1) throw new Error('Stored demo ball position is missing from the seeded match.');

  const position = (index + 1) % demoDeliveries.length;
  return { ...demoDeliveries[position], seq: previous.seq + 1, cycle: previous.cycle + Number(position === 0) };
}
