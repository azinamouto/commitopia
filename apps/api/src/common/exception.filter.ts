import { Catch, Inject, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import type { ApiErrorCode } from '../contracts';
import { ERROR_HTTP_STATUS } from '../contracts';
import { DomainError } from './domain-error';
import { StructuredLogger } from './logger';
import type { ApiRequest } from './request-context';

export const LOGGER = Symbol('LOGGER');

const GENERIC_MESSAGE: Partial<Record<ApiErrorCode, string>> = {
  NOT_FOUND: 'Not found.',
  VALIDATION_FAILED: 'The request is not valid.',
  RATE_LIMITED: 'Too many requests.',
  UNAUTHENTICATED: 'Authentication required.',
  INTERNAL_ERROR: 'Something went wrong. Quote the request id when reporting this.',
};

interface HttpLike {
  status?: number;
  statusCode?: number;
  type?: string;
}

/**
 * Maps every thrown value to ApiErrorBody. Unexpected errors become INTERNAL_ERROR: the client sees
 * a request id and a generic sentence, never a stack, SQL text, or library message.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(@Inject(LOGGER) private readonly logger: StructuredLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<ApiRequest>();
    const res = http.getResponse<Response>();
    const requestId = req.requestId ?? 'unknown';

    let error: DomainError;
    if (exception instanceof DomainError) {
      error = exception;
    } else {
      const e = (exception ?? {}) as HttpLike;
      const status = e.status ?? e.statusCode;
      if (status === 404) error = new DomainError('NOT_FOUND', GENERIC_MESSAGE.NOT_FOUND!);
      else if (status === 400 || status === 413 || status === 415 || e.type === 'entity.parse.failed') {
        error = new DomainError('VALIDATION_FAILED', GENERIC_MESSAGE.VALIDATION_FAILED!, {
          details: [{ path: '', issue: status === 413 ? 'request body too large' : 'malformed request body' }],
        });
      } else if (status === 429) error = new DomainError('RATE_LIMITED', GENERIC_MESSAGE.RATE_LIMITED!);
      else if (status === 401) error = new DomainError('UNAUTHENTICATED', GENERIC_MESSAGE.UNAUTHENTICATED!);
      else {
        error = new DomainError('INTERNAL_ERROR', GENERIC_MESSAGE.INTERNAL_ERROR!);
        const name = exception instanceof Error ? exception.name : typeof exception;
        const code = (exception as { code?: unknown } | null)?.code;
        this.logger.event('error', 'unhandled_exception', {
          requestId,
          errorName: name,
          errorCode: typeof code === 'string' ? code : undefined,
          route: req.path,
        });
      }
    }

    if (error.options.retryAfterSeconds !== undefined) res.setHeader('Retry-After', String(error.options.retryAfterSeconds));
    res.status(ERROR_HTTP_STATUS[error.code]).json(error.toBody(requestId));
  }
}
