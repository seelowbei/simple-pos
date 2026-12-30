import { useQuery } from "@tanstack/react-query";
import { api, request } from "./api.ts";

/** Undefined until the server answers. */
export function useEnvironment() {
  const { data } = useQuery({
    queryKey: ["environment"],
    queryFn: ({ signal }) => request(api.GET("/api/health", { signal })),
    staleTime: Infinity,
  });
  return data?.environment;
}
