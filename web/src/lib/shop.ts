import { queryOptions, useQuery } from "@tanstack/react-query";
import { api, request } from "./api.ts";

export const shopQuery = queryOptions({
  queryKey: ["shop"],
  queryFn: ({ signal }) => request(api.GET("/api/me", { signal })),
});

export function useShop() {
  return useQuery(shopQuery);
}
