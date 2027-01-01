export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Thrown when the request never reached the server, so callers can fall back to offline behaviour. */
export class OfflineError extends Error {
  constructor() {
    super("You appear to be offline");
  }
}

let csrf = "";
export const setCsrf = (token: string) => (csrf = token);

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  idempotencyKey?: string;
}

export async function api<T>(path: string, { method = "GET", body, idempotencyKey }: RequestOptions = {}): Promise<T> {
  const form = body instanceof FormData;
  const headers: Record<string, string> = {};
  if (body !== undefined && !form) headers["content-type"] = "application/json";
  if (method !== "GET") headers["x-csrf-token"] = csrf;
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers,
      credentials: "same-origin",
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    throw new OfflineError();
  }
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    // A proxy answering for an unreachable API returns no JSON body.
    if (!payload?.error && res.status >= 500) throw new OfflineError();
    throw new ApiError(
      res.status,
      payload?.error?.code ?? "ERROR",
      payload?.error?.message ?? "Request failed",
      payload?.error?.details,
    );
  }
  return payload.data as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
