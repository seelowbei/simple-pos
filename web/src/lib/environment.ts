import { useQuery } from "@tanstack/react-query";
import { api, request } from "./api.ts";

export function useEnvironment() {
  const { data } = useQuery({
    queryKey: ["environment"],
    queryFn: ({ signal }) => request(api.GET("/api/health", { signal })),
    staleTime: Infinity,
  });
  return data?.environment;
}
