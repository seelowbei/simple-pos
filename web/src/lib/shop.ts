import { useQuery } from "@tanstack/react-query";
import { api, request } from "./api.ts";

/** The signed-in shop. */
export function useShop() {
  return useQuery({
    queryKey: ["shop"],
    queryFn: ({ signal }) => request(api.GET("/api/me", { signal })),
  });
}
