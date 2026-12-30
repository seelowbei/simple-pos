import { queryOptions, useQuery } from "@tanstack/react-query";
import { api, request } from "./api.ts";

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: ({ signal }) => request(api.GET("/api/me", { signal })),
});

export function useShop() {
  return useQuery({ ...meQuery, select: ({ shop }) => shop });
}
