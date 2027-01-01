export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}
export const badRequest = (message: string, details?: unknown) => new AppError(400, "BAD_REQUEST", message, details);
export const unauthorized = (message = "Sign in to continue") => new AppError(401, "UNAUTHENTICATED", message);
export const forbidden = (message = "You do not have permission to do that") => new AppError(403, "FORBIDDEN", message);
/** Used for resources that exist but are invisible to the caller, so ids cannot be probed. */
export const notFound = (what = "Resource") => new AppError(404, "NOT_FOUND", `${what} not found`);
export const conflict = (message: string, details?: unknown, code = "CONFLICT") =>
  new AppError(409, code, message, details);
