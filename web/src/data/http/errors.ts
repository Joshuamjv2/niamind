/** Every failed call to the API ends up as one of these. `code` is stable; `message` is safe to show. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Seconds to wait, when the server said so (429). */
  get retryAfter(): number | undefined {
    const v = this.details.retry_after;
    return typeof v === 'number' ? v : undefined;
  }

  /** Per-field messages of a 422, keyed by field name. */
  get fields(): Record<string, string> {
    const list = this.details.fields;
    const out: Record<string, string> = {};
    if (Array.isArray(list)) {
      for (const f of list) {
        if (f && typeof f === 'object' && 'field' in f && 'message' in f) out[String(f.field)] = String(f.message);
      }
    }
    return out;
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}
