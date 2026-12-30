import { expect, test } from "vitest";
import {
  dayTicks,
  formatFullDay,
  formatPeriod,
  formatRange,
  formatWeekday,
  lastSevenDays,
  rangeProblem,
} from "./report-days.ts";

test.each([
  ["2026-12-29T15:59:59Z", "2026-12-23", "2026-12-29"],
  ["2026-12-29T16:00:00Z", "2026-12-24", "2026-12-30"],
  ["2027-01-02T16:00:00Z", "2026-12-28", "2027-01-03"],
])("at %s the last seven Singapore days are %s to %s", (now, from, to) => {
  expect(lastSevenDays(Date.parse(now))).toEqual({ from, to });
});

test.each([
  ["2026-12-29", "2026-12-29", null],
  ["2026-01-01", "2027-01-01", null],
  ["2026-01-01", "2027-01-02", "too-long"],
  ["2026-12-30", "2026-12-29", "reversed"],
  ["", "2026-12-29", "incomplete"],
  ["2026-12-29", "", "incomplete"],
  ["0202-12-23", "2026-12-29", "incomplete"],
  ["2026-12-29", "22026-12-29", "incomplete"],
])("the range %s to %s has the problem %s", (from, to, problem) => {
  expect(rangeProblem({ from, to })).toBe(problem);
});

test.each([
  ["2026-12-29", "2026-12-29", "29 Dec 2026", "December"],
  ["2026-12-23", "2026-12-29", "23 to 29 Dec 2026", "December"],
  ["2026-11-28", "2026-12-04", "28 Nov to 4 Dec 2026", "28 Nov to 4 Dec 2026"],
  ["2025-12-30", "2026-01-05", "30 Dec 2025 to 5 Jan 2026", "30 Dec 2025 to 5 Jan 2026"],
  ["2025-12-30", "2026-12-30", "30 Dec 2025 to 30 Dec 2026", "30 Dec 2025 to 30 Dec 2026"],
])("%s to %s reads “%s”", (from, to, range, period) => {
  expect(formatRange({ from, to })).toBe(range);
  expect(formatPeriod({ from, to })).toBe(period);
});

test("days keep their date", () => {
  expect(formatWeekday("2026-12-23")).toBe("Wed 23");
  expect(formatFullDay("2026-12-23")).toBe("Wed 23 Dec 2026");
});

const daysFrom = (first: string, count: number) =>
  Array.from({ length: count }, (_, index) =>
    new Date(Date.parse(first) + index * 86_400_000).toISOString().slice(0, 10),
  );

test("a month is labelled by week, without a label that would run off the end", () => {
  expect(dayTicks(daysFrom("2026-12-01", 30))).toEqual([
    { index: 0, label: "1 Dec" },
    { index: 7, label: "8 Dec" },
    { index: 14, label: "15 Dec" },
    { index: 21, label: "22 Dec" },
  ]);
});

test("a year is labelled by month, with at most six labels", () => {
  const ticks = dayTicks(daysFrom("2025-12-30", 366));
  expect(ticks.map(({ label }) => label)).toEqual(["Jan", "Mar", "May", "Jul", "Sept", "Nov"]);
  expect(ticks[0]!.index).toBe(2);
});
