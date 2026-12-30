import { expect, test } from "vitest";
import {
  describeDates,
  formatDateTime,
  formatDay,
  formatShortDateTime,
  formatTime,
  singaporeDay,
} from "./order-dates.ts";

test("shows times in Singapore, whatever the time zone of the device", () => {
  expect(formatTime("2026-12-29T09:12:00Z")).toBe("5:12 pm");
  expect(formatShortDateTime("2026-12-29T16:05:00Z")).toBe("30 Dec, 12:05 am");
  expect(formatDateTime("2026-12-31T16:00:00Z")).toBe("1 Jan 2027, 12:00 am");
});

test("the Singapore day changes at 4 pm UTC", () => {
  expect(singaporeDay(new Date("2026-12-29T15:59:59Z"))).toBe("2026-12-29");
  expect(singaporeDay(new Date("2026-12-29T16:00:00Z"))).toBe("2026-12-30");
});

test("describes the chosen dates", () => {
  expect(formatDay("2026-12-05")).toBe("5 Dec 2026");
  expect(describeDates("2026-12-25", "2026-12-25")).toBe("on 25 Dec 2026");
  expect(describeDates("2026-12-25", "2027-01-02")).toBe("from 25 Dec 2026 to 2 Jan 2027");
  expect(describeDates("2026-12-25", "")).toBe("since 25 Dec 2026");
  expect(describeDates("", "2026-12-25")).toBe("up to 25 Dec 2026");
  expect(describeDates("", "")).toBeNull();
});
