import { useState, type PointerEvent } from "react";
import { Table, TableCell, TableHead, TableRow } from "../../components/ui/Table.tsx";
import { cn } from "../../lib/cn.ts";
import { formatCents } from "../../lib/money.ts";
import { chartScale } from "./chart-scale.ts";
import { dayTicks, formatFullDay } from "./report-days.ts";
import type { SalesReport } from "./use-report.ts";

type LongDailyChartProps = { days: SalesReport["by_day"] };

const slider = cn(
  "block h-11 cursor-pointer appearance-none rounded-field bg-transparent",
  "[&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-input",
  "[&::-webkit-slider-thumb]:-mt-2.5 [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary",
  "[&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-input",
  "[&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary",
);

export function LongDailyChart({ days }: LongDailyChartProps) {
  const [index, setIndex] = useState(days.length - 1);
  const count = days.length;
  const chosen = days[index]!;
  const { max, min, zero, bar } = chartScale(days.map((day) => day.net_sales_cents));

  const gap = count > 62 ? 0 : 0.25;
  const bars = days.map(({ net_sales_cents }, position) => {
    const { start, size } = bar(net_sales_cents);
    return `M${position + gap / 2} ${100 - start - size}h${1 - gap}v${size}h${gap - 1}z`;
  });

  const point = (event: PointerEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const position = Math.floor(((event.clientX - left) / width) * count);
    setIndex(Math.min(count - 1, Math.max(0, position)));
  };

  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-muted-foreground">{formatFullDay(chosen.day)}</span>
        <strong className="text-xl font-semibold tabular-nums">
          {formatCents(chosen.net_sales_cents)}
        </strong>
      </p>
      <div aria-hidden className="mt-3 text-sm text-muted-foreground tabular-nums">
        <p className="mb-1 text-right">{formatCents(max)}</p>
        <div
          data-testid="daily-bars"
          className="relative h-42 border-t"
          onPointerDown={point}
          onPointerMove={point}
        >
          <svg
            viewBox={`0 0 ${count} 100`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full"
          >
            <path d={bars.join("")} className="fill-muted-foreground" />
            <path d={bars[index]} className="fill-primary" />
          </svg>
          <span
            className="absolute inset-x-0 border-t border-input"
            style={{ bottom: `${zero}%` }}
          />
          <span
            className="absolute -top-2 bottom-0 w-0.5 -translate-x-1/2 bg-primary"
            style={{ left: `${((index + 0.5) / count) * 100}%` }}
          />
        </div>
        {min < 0 && <p className="mt-1 text-right">{formatCents(min)}</p>}
        <div className="relative mt-1.5 h-5">
          {dayTicks(days.map(({ day }) => day)).map((tick) => (
            <span
              key={tick.index}
              className="absolute whitespace-nowrap"
              style={{ left: `${(tick.index / count) * 100}%` }}
            >
              {tick.label}
            </span>
          ))}
        </div>
      </div>
      {/* The margins put the middle of the 24 px thumb under the middle of the chosen bar. */}
      <input
        type="range"
        aria-label="Day"
        aria-valuetext={`${formatFullDay(chosen.day)}, ${formatCents(chosen.net_sales_cents)}`}
        min={0}
        max={count - 1}
        value={index}
        onChange={(event) => setIndex(event.target.valueAsNumber)}
        className={slider}
        style={{
          marginLeft: `calc(${50 / count}% - 12px)`,
          width: `calc(${100 - 100 / count}% + 24px)`,
        }}
      />
      <DayTable days={days} />
    </div>
  );
}

function DayTable({ days }: LongDailyChartProps) {
  return (
    <details>
      <summary className="flex min-h-11 w-fit cursor-pointer items-center font-semibold underline underline-offset-4">
        Every day as a table
      </summary>
      <div
        role="region"
        aria-label="Net sales by day"
        tabIndex={0}
        className="max-h-96 overflow-y-auto rounded-field border"
      >
        <Table>
          <thead>
            <tr>
              <TableHead>Day</TableHead>
              <TableHead className="text-right">Net sales</TableHead>
            </tr>
          </thead>
          <tbody>
            {days.map(({ day, net_sales_cents }) => (
              <TableRow key={day}>
                <TableCell>{formatFullDay(day)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCents(net_sales_cents)}
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
    </details>
  );
}
