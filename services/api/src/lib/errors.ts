import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** An error the API answers with `{ error: code }`. Codes are stable; clients show their own copy. */
export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export const badRequest = (code: string, message?: string) => new ApiError(400, code, message);
