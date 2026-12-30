import { expect, test } from "vitest";
import { chartScale } from "./chart-scale.ts";

test("bars start at zero and the best day fills the chart", () => {
  const scale = chartScale([5000, 0, 10_000]);
  expect(scale.zero).toBe(0);
  expect(scale.bar(5000)).toEqual({ start: 0, size: 50 });
  expect(scale.bar(0)).toEqual({ start: 0, size: 0 });
  expect(scale.bar(10_000)).toEqual({ start: 0, size: 100 });
});

test("a negative day goes below the zero line", () => {
  const scale = chartScale([7500, -2500]);
  expect(scale.zero).toBe(25);
  expect(scale.bar(7500)).toEqual({ start: 25, size: 75 });
  expect(scale.bar(-2500)).toEqual({ start: 0, size: 25 });
});

test("only negative days hang from the top", () => {
  const scale = chartScale([-1000, -500]);
  expect(scale.zero).toBe(100);
  expect(scale.bar(-500)).toEqual({ start: 50, size: 50 });
});

test("days without sales have no bar", () => {
  expect(chartScale([0, 0]).bar(0)).toEqual({ start: 0, size: 0 });
});
