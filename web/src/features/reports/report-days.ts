const DAY_MS = 86_400_000;
const SINGAPORE_OFFSET_MS = 8 * 3_600_000;

export const MAX_REPORT_DAYS = 366;

/** Singapore days, `YYYY-MM-DD`, both inclusive. */
export type DayRange = { from: string; to: string };

const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function lastSevenDays(now = Date.now()): DayRange {
  const today = now + SINGAPORE_OFFSET_MS;
  return { from: toDay(today - 6 * DAY_MS), to: toDay(today) };
}

export type RangeProblem = "incomplete" | "reversed" | "too-long";

/** Refuses years such as 0002, which a date field reports while the year is being typed. */
const isTypedInFull = (day: string) => /^[2-9]\d{3}-\d\d-\d\d$/.test(day);

export function rangeProblem({ from, to }: DayRange): RangeProblem | null {
  if (!isTypedInFull(from) || !isTypedInFull(to)) return "incomplete";
  if (to < from) return "reversed";
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  return days > MAX_REPORT_DAYS ? "too-long" : null;
}

function formatter(options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat("en-SG", { ...options, timeZone: "UTC" });
  return (day: string) => {
    const parts = format.formatToParts(Date.parse(day));
    return parts
      .filter(({ type }) => type !== "literal")
      .map(({ value }) => value)
      .join(" ");
  };
}

export const formatWeekday = formatter({ weekday: "short", day: "numeric" });
export const formatDayMonth = formatter({ day: "numeric", month: "short" });
export const formatFullDay = formatter({
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const formatDate = formatter({ day: "numeric", month: "short", year: "numeric" });
const formatShortMonth = formatter({ month: "short" });
const formatMonth = formatter({ month: "long" });

export function formatRange({ from, to }: DayRange): string {
  if (from === to) return formatDate(to);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const start = sameMonth
    ? String(Number(from.slice(8)))
    : sameYear
      ? formatDayMonth(from)
      : formatDate(from);
  return `${start} to ${formatDate(to)}`;
}

export const formatPeriod = (range: DayRange) =>
  range.from.slice(0, 7) === range.to.slice(0, 7) ? formatMonth(range.to) : formatRange(range);

export type Tick = { index: number; label: string };

const MAX_TICKS = 6;
/** A label further right than this would run off the end of the axis. */
const LAST_TICK = 0.88;

export function dayTicks(days: string[]): Tick[] {
  const byMonth = days.length > 62;
  const starts = days.flatMap((day, index) =>
    (byMonth ? day.endsWith("-01") : index % 7 === 0) ? [{ day, index }] : [],
  );
  const step = Math.ceil(starts.length / MAX_TICKS);
  return starts
    .filter((_, position) => position % step === 0)
    .filter(({ index }) => index <= days.length * LAST_TICK)
    .map(({ day, index }) => ({
      index,
      label: byMonth ? formatShortMonth(day) : formatDayMonth(day),
    }));
}
