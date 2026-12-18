/** Inclusive range, matching `random.randint(0, maxInclusive)`. */
export type Rng = {
  int(maxInclusive: number): number;
};

export function sequenceRng(values: readonly number[]): Rng {
  let index = 0;
  return {
    int(maxInclusive) {
      const next = values[index];
      index += 1;
      if (next === undefined) throw new Error("Rng sequence ran out.");
      if (!Number.isInteger(next) || next < 0 || next > maxInclusive) {
        throw new Error(`Rng value ${next} is outside 0..${maxInclusive}.`);
      }
      return next;
    },
  };
}
