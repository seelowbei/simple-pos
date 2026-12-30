import { Loading, Skeleton } from "../../components/Loading.tsx";

const barHeights = ["h-3/5", "h-4/5", "h-1/5", "h-full", "h-11/12", "h-3/5", "h-2/5"];

export function ReportLoading() {
  return (
    <Loading>
      <Skeleton className="h-4 w-20" />
      <Skeleton className="mt-3 h-11 w-56" />
      <Skeleton className="mt-8 h-6 w-64 max-w-full" />
      <div className="mt-4 flex h-44 items-end gap-4 border-b">
        {barHeights.map((height, day) => (
          <div key={day} className="flex h-full min-w-0 flex-1 items-end justify-center">
            <Skeleton className={`w-12 max-w-full ${height}`} />
          </div>
        ))}
      </div>
      <Skeleton className="mt-8 h-6 w-28" />
      <Rows count={5} />
    </Loading>
  );
}

export function BreakdownsLoading() {
  return (
    <div aria-hidden className="mt-4 space-y-8 wide:mt-0">
      {[3, 3, 3].map((rows, section) => (
        <div key={section}>
          <Skeleton className="h-6 w-36" />
          <Rows count={rows} />
        </div>
      ))}
    </div>
  );
}

const Rows = ({ count }: { count: number }) =>
  Array.from({ length: count }, (_, row) => (
    <div key={row} className="mt-4 flex justify-between">
      <Skeleton className="h-3.5 w-2/5" />
      <Skeleton className="h-3.5 w-16" />
    </div>
  ));
