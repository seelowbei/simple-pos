import type { CSSProperties } from "react";
import { formatCents } from "../../lib/money.ts";
import { chartScale } from "./chart-scale.ts";
import { LongDailyChart } from "./LongDailyChart.tsx";
import { formatWeekday } from "./report-days.ts";
import type { SalesReport } from "./use-report.ts";

export type Days = SalesReport["by_day"];

const MAX_LABELLED_DAYS = 7;

export function DailyChart({ days }: { days: Days }) {
  return days.length > MAX_LABELLED_DAYS ? (
    <LongDailyChart days={days} />
  ) : (
    <LabelledChart days={days} />
  );
}

function LabelledChart({ days }: { days: Days }) {
  const scale = chartScale(days.map((day) => day.net_sales_cents));
  return (
    <ul className="grid grid-cols-[auto_1fr_auto] gap-x-3 wide:flex wide:gap-0">
      {days.map(({ day, net_sales_cents }) => {
        const { start, size } = scale.bar(net_sales_cents);
        const position = {
          "--zero": `${scale.zero}%`,
          "--start": `${start}%`,
          "--size": `${size}%`,
          "--end": `${start + size}%`,
        } as CSSProperties;
        return (
          <li
            key={day}
            style={position}
            className="col-span-3 grid h-8 grid-cols-subgrid items-center wide:flex wide:h-auto wide:min-w-0 wide:flex-1 wide:flex-col-reverse wide:items-stretch wide:gap-2 wide:pt-8"
          >
            <span className="text-[15px] text-muted-foreground wide:text-center wide:text-sm">
              {formatWeekday(day)}
            </span>{" "}
            <span className="contents wide:relative wide:block wide:h-42">
              <span aria-hidden className="relative self-stretch wide:absolute wide:inset-0">
                <span className="absolute inset-y-1.5 left-(--start) w-(--size) rounded-sm bg-primary wide:inset-x-0 wide:top-auto wide:bottom-(--start) wide:mx-auto wide:h-(--size) wide:w-12 wide:max-w-3/5" />
                <span className="absolute inset-y-0 left-(--zero) border-l border-input wide:inset-x-0 wide:top-auto wide:bottom-(--zero) wide:border-t wide:border-l-0" />
              </span>
              <span className="text-right text-[15px] tabular-nums wide:absolute wide:inset-x-0 wide:bottom-(--end) wide:pb-1.5 wide:text-center wide:text-sm">
                {formatCents(net_sales_cents)}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
