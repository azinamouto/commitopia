import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { StructuredLogger } from './logger';

export interface AuthContext {
  userId: string;
  sessionId: string;
  username: string;
  csrfToken: string;
  testIdentity: boolean;
}

export interface ApiRequest extends Request {
  requestId: string;
  auth?: AuthContext;
}

/**
 * Request id, security headers and the access log. The request id is always generated here; an inbound
 * X-Request-Id is ignored so clients cannot forge log correlation. The access log carries method, route
 * (path without query), status and duration only: never headers, cookies, bodies or query strings.
 */
export function requestContext(logger: StructuredLogger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const r = req as ApiRequest;
    r.requestId = randomUUID();
    const started = process.hrtime.bigint();
    res.setHeader('X-Request-Id', r.requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.removeHeader('X-Powered-By');
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    res.on('finish', () => {
      logger.event('info', 'request', {
        requestId: r.requestId,
        method: req.method,
        route: req.path,
        status: res.statusCode,
        durationMs: Number((process.hrtime.bigint() - started) / 1_000_000n),
        userId: r.auth?.userId,
      });
    });
    next();
  };
}
