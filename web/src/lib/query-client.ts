import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api.ts";

const isTemporary = (error: unknown) =>
  error instanceof ApiError && (error.code === "NETWORK" || error.code === "UNKNOWN");

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: (count, error) => count < 2 && isTemporary(error) } },
  });
