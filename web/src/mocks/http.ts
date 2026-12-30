import { createOpenApiHttp } from "openapi-msw";
import type { paths } from "../lib/api-types.ts";

export const http = createOpenApiHttp<paths>();

export const notFound = {
  error: { code: "NOT_FOUND", message: "Not found." },
} as const;
