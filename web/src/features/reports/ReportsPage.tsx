import { CalendarDays, ChartColumn } from "lucide-react";
import { useId, useState } from "react";
import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { ApiError } from "../../lib/api.ts";
import { Breakdowns } from "./Breakdowns.tsx";
import { DailyChart } from "./DailyChart.tsx";
import {
  formatPeriod,
  formatRange,
  lastSevenDays,
  MAX_REPORT_DAYS,
  rangeProblem,
  type DayRange,
  type RangeProblem,
} from "./report-days.ts";
import { BreakdownsLoading, ReportLoading } from "./ReportLoading.tsx";
import { TopItems } from "./TopItems.tsx";
import { Totals } from "./Totals.tsx";
import { useReport, type SalesReport } from "./use-report.ts";

const rangeMessages: Record<RangeProblem, { title: string; detail: string }> = {
  incomplete: { title: "Choose both dates", detail: "The report needs a first and a last day." },
  reversed: {
    title: "The dates are the wrong way round",
    detail: "Choose a “To” date that is on or after the “From” date.",
  },
  "too-long": {
    title: "These dates are too far apart",
    detail: `A report can cover up to ${MAX_REPORT_DAYS} days.`,
  },
};

export default function ReportsPage() {
  const [range, setRange] = useState(() => lastSevenDays());
  const { data, error, isFetching, refetch } = useReport(range);
  const problemId = useId();

  const problem = rangeProblem(range);
  const report = problem ? undefined : data;
  const hasSales = report && (report.gross_sales_cents > 0 || report.refunds_cents > 0);
  const isLoading = !problem && !report && !error;

  const content = () => {
    if (problem) {
      return (
        <div id={problemId} className="flex flex-1 flex-col">
          <StateMessage
            icon={CalendarDays}
            alert={problem !== "incomplete"}
            {...rangeMessages[problem]}
          />
        </div>
      );
    }
    if (!report) {
      if (!error) return <ReportLoading />;
      const offline = error instanceof ApiError && error.code === "NETWORK";
      return (
        <StateMessage
          tone="problem"
          title="The report didn’t load"
          detail={
            offline
              ? "We couldn’t reach the server. Check your connection."
              : "Something went wrong on our side."
          }
          action={
            <Button size="large" busy={isFetching} onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      );
    }
    if (!hasSales) {
      return (
        <StateMessage
          icon={ChartColumn}
          title={`No sales on ${formatRange(range)}`}
          detail="Choose other dates to see more sales."
        />
      );
    }
    return <Report key={`${range.from} ${range.to}`} report={report} range={range} />;
  };

  const dateField = (label: string, end: keyof DayRange) => (
    <Field label={label} className="wide:w-43">
      {(control) => (
        <Input
          {...control}
          type="date"
          max="9999-12-31"
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          value={range[end]}
          onChange={(event) => setRange({ ...range, [end]: event.target.value })}
        />
      )}
    </Field>
  );

  return (
    <>
      <PhoneMenuHeader title="Sales report" />
      <main className="flex flex-1 flex-col wide:min-h-0 wide:flex-row">
        <div className="flex min-w-0 flex-1 flex-col p-4 wide:overflow-y-auto wide:p-6">
          <div className="mb-5 grid grid-cols-2 gap-3 wide:flex wide:items-center">
            <h1 className="mr-auto hidden text-3xl font-semibold wide:block">Sales report</h1>
            {dateField("From", "from")}
            {dateField("To", "to")}
          </div>
          {content()}
        </div>
        {hasSales || isLoading ? (
          <aside
            aria-label="Breakdowns"
            className="flex flex-col px-4 pb-6 wide:w-80 wide:shrink-0 wide:overflow-y-auto wide:bg-muted wide:p-6"
          >
            {hasSales ? <Breakdowns report={report} /> : <BreakdownsLoading />}
          </aside>
        ) : (
          // Keeps the date fields in place while the dates change.
          <div className="hidden w-80 shrink-0 bg-muted wide:block" />
        )}
      </main>
    </>
  );
}

function Report({ report, range }: { report: SalesReport; range: DayRange }) {
  return (
    <>
      <Totals report={report} />
      <section className="mt-5 border-t pt-5 wide:mt-6 wide:border-t-0 wide:pt-0">
        <h2 className="mb-3 text-xl font-semibold text-balance wide:text-[22px]">
          Net sales by day, {formatPeriod(range)}
        </h2>
        <DailyChart days={report.by_day} />
      </section>
      <section className="mt-5 border-t pt-5 wide:mt-6 wide:border-t-0 wide:pt-0">
        <h2 className="text-xl font-semibold wide:text-[22px]">Top items</h2>
        <TopItems items={report.by_item} />
      </section>
    </>
  );
}
