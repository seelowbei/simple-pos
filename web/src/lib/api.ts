import createClient from "openapi-fetch";
import type { components, paths } from "./api-types.ts";

export type Schemas = components["schemas"];

/** NETWORK: no answer from the server. UNKNOWN: an answer without the API's error shape. */
export type ApiErrorCode = Schemas["ErrorCode"] | "NETWORK" | "UNKNOWN";

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  /** The HTTP status, or 0 when the server did not answer. */
  readonly status: number;

  constructor(code: ApiErrorCode, message: string, status: number, options?: ErrorOptions) {
    super(message, options);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

/** Use it through `request`, which turns failures into an `ApiError`. */
export const api = createClient<paths>({
  baseUrl: window.location.origin,
  // Looks fetch up on every call, because the mock server replaces it after this file loads.
  fetch: (input) => globalThis.fetch(input),
});

type Result = { data?: unknown; error?: unknown; response: Response };
type Data<R extends Result> = Extract<R, { error?: never }>["data"];

/** Returns the response data, or throws an `ApiError`: `await request(api.GET("/api/items"))`. */
export async function request<R extends Result>(call: Promise<R>): Promise<Data<R>> {
  let result: R;
  try {
    result = await call;
  } catch (cause) {
    if (cause instanceof Error && cause.name === "AbortError") throw cause;
    if (cause instanceof SyntaxError) {
      throw new ApiError("UNKNOWN", "The server's answer could not be read.", 0, { cause });
    }
    throw new ApiError("NETWORK", "The server could not be reached.", 0, { cause });
  }
  const { data, error, response } = result;
  if (response.ok) return data as Data<R>;
  if (isErrorOut(error)) {
    throw new ApiError(error.error.code, error.error.message, response.status);
  }
  throw new ApiError("UNKNOWN", "Something went wrong on the server.", response.status);
}

function isErrorOut(body: unknown): body is Schemas["ErrorOut"] {
  const detail = (body as Partial<Schemas["ErrorOut"]> | null | undefined)?.error;
  return typeof detail?.code === "string" && typeof detail.message === "string";
}
