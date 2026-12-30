import { useQuery } from "@tanstack/react-query";
import { api, request, type Schemas } from "../../lib/api.ts";
import { rangeProblem, type DayRange } from "./report-days.ts";

export type SalesReport = Schemas["SalesReport"];

export function useReport({ from, to }: DayRange) {
  return useQuery({
    queryKey: ["reports", "sales", from, to],
    queryFn: ({ signal }) =>
      request(api.GET("/api/reports/sales", { params: { query: { from, to } }, signal })),
    enabled: rangeProblem({ from, to }) === null,
    // By default TanStack Query waits silently while offline, so no error would show.
    networkMode: "always",
  });
}
