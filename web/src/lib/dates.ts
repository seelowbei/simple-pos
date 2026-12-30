const timeZone = "Asia/Singapore";

const dateParts = new Intl.DateTimeFormat("en-SG", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone,
});

function read(iso: string) {
  const parts = dateParts.formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return {
    day: `${part("day")} ${part("month")}`,
    year: part("year"),
    time: `${part("hour")}:${part("minute")} ${part("dayPeriod")?.toLowerCase()}`,
  };
}

export const formatTime = (iso: string) => read(iso).time;

export function formatShortDateTime(iso: string) {
  const { day, time } = read(iso);
  return `${day}, ${time}`;
}

export function formatDateTime(iso: string) {
  const { day, year, time } = read(iso);
  return `${day} ${year}, ${time}`;
}

export function formatDay(date: string) {
  return formatDate(`${date}T12:00:00+08:00`);
}

export function singaporeDay(moment: Date) {
  const parts = new Intl.DateTimeFormat("en-SG", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone,
  }).formatToParts(moment);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function describeDates(from: string, to: string) {
  if (from && to) {
    return from === to ? `on ${formatDay(from)}` : `from ${formatDay(from)} to ${formatDay(to)}`;
  }
  if (from) return `since ${formatDay(from)}`;
  if (to) return `up to ${formatDay(to)}`;
  return null;
}

export function formatDate(iso: string) {
  const { day, year } = read(iso);
  return `${day} ${year}`;
}
