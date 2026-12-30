export function chartScale(amounts: number[]) {
  const max = Math.max(0, ...amounts);
  const min = Math.min(0, ...amounts);
  const span = max - min || 1;
  const position = (cents: number) => ((cents - min) / span) * 100;
  return {
    max,
    min,
    zero: position(0),
    bar: (cents: number) => ({
      start: position(Math.min(0, cents)),
      size: (Math.abs(cents) / span) * 100,
    }),
  };
}
