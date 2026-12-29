import { createOpenApiHttp } from "openapi-msw";
import type { paths } from "../lib/api-types.ts";

/** Handlers made with this only accept paths and responses that are in the API contract. */
export const http = createOpenApiHttp<paths>();

export const notFound = {
  error: { code: "NOT_FOUND", message: "Not found." },
} as const;
