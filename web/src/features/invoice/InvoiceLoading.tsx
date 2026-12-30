import { Loading, Skeleton } from "../../components/Loading.tsx";

export function InvoiceLoading() {
  return (
    <>
      <h1 className="sr-only">Invoice</h1>
      <Loading label="Loading invoice">
        <Skeleton className="h-11" />
        <Skeleton className="mt-5 h-8 w-3/5" />
        <Skeleton className="mt-3 h-3.5 w-4/5" />
        <div className="mt-5 space-y-3.5 border-y border-foreground py-4">
          <Skeleton className="h-4.5 w-1/2" />
          <Skeleton className="h-3.5" />
          <Skeleton className="h-3.5" />
        </div>
        {Array.from({ length: 4 }, (_, row) => (
          <div key={row} className="flex justify-between border-b py-4">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3.5 w-1/6" />
          </div>
        ))}
        <div className="mt-6 flex justify-between">
          <Skeleton className="h-9 w-1/5" />
          <Skeleton className="h-9 w-1/3" />
        </div>
      </Loading>
    </>
  );
}
