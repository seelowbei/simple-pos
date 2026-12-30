import { queryOptions, useQuery } from "@tanstack/react-query";
import { api, request } from "./api.ts";

export const shopQuery = queryOptions({
  queryKey: ["shop"],
  queryFn: ({ signal }) => request(api.GET("/api/me", { signal })),
});

/** The signed-in shop. */
export function useShop() {
  return useQuery(shopQuery);
}
