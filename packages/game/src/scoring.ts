export const JURY_POINTS = 500;
export const PAIR_POINTS = 1000;
export const WIN_POINTS = 3000;

export type Player = { name: string; points: number };
export type PointGain = { name: string; points: number };

/** `list.index(max(list))`: the earliest slot wins a tie. */
export function firstMaxIndex(counts: readonly number[]): number {
  let best = 0;
  for (let index = 1; index < counts.length; index += 1) {
    if ((counts[index] ?? 0) > (counts[best] ?? 0)) best = index;
  }
  return best;
}

export function scoreRound(
  players: readonly Player[],
  target: string,
  chameleon: string,
  correct: boolean,
): { players: Player[]; gains: PointGain[] } {
  const gains: PointGain[] = [];
  const next = players.map((player) => ({ ...player }));
  for (const player of next) {
    const juror = player.name !== target && player.name !== chameleon;
    const pair = player.name === target || player.name === chameleon;
    if (correct && juror) {
      player.points += JURY_POINTS;
      gains.push({ name: player.name, points: JURY_POINTS });
    } else if (!correct && pair) {
      player.points += PAIR_POINTS;
      gains.push({ name: player.name, points: PAIR_POINTS });
    }
  }
  return { players: next, gains };
}

/** Players who reached 3000. A higher score beats a lower one. A tie shares the win. */
export function winners(players: readonly Player[]): string[] | null {
  const crossed = players.filter((player) => player.points >= WIN_POINTS);
  if (crossed.length === 0) return null;
  const high = Math.max(...crossed.map((player) => player.points));
  return crossed
    .filter((player) => player.points === high)
    .map((player) => player.name);
}

export function standings(players: readonly Player[]): Player[] {
  return [...players].sort((a, b) => b.points - a.points);
}
