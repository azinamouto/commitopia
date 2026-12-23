import { ERROR_HTTP_STATUS, type ApiErrorBody, type ApiErrorCode } from '../contracts';

export interface DomainErrorOptions {
  details?: Array<{ path: string; issue: string }>;
  currentRevision?: number;
  retryAfterSeconds?: number;
}

/** The only error type controllers and services throw on purpose. Everything else becomes INTERNAL_ERROR. */
export class DomainError extends Error {
  readonly status: number;

  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly options: DomainErrorOptions = {},
  ) {
    super(message);
    this.name = 'DomainError';
    this.status = ERROR_HTTP_STATUS[code];
  }

  toBody(requestId: string): ApiErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        requestId,
        ...(this.options.details ? { details: this.options.details } : {}),
        ...(this.options.currentRevision !== undefined ? { currentRevision: this.options.currentRevision } : {}),
        ...(this.options.retryAfterSeconds !== undefined ? { retryAfterSeconds: this.options.retryAfterSeconds } : {}),
      },
    };
  }
}
