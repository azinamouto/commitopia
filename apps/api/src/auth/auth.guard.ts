import { Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DomainError } from '../common/domain-error';
import { RateLimitService } from '../common/rate-limit';
import type { ApiRequest } from '../common/request-context';
import { CONFIG, type AppConfig } from '../config/config';
import { SESSION_COOKIE, SessionService, parseCookie, safeEqual } from './session.service';

const PUBLIC = 'commitopia:public';
const SKIP_CSRF = 'commitopia:skip-csrf';

/** Route needs no session. A valid session is still attached when present. */
export const Public = () => SetMetadata(PUBLIC, true);
/** Route is exempt from the CSRF check (only routes that cannot act on an existing session). */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF, true);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Per-IP rate limit for every route. Runs before authentication so unauthenticated floods are cheap to reject. */
@Injectable()
export class IpRateLimitGuard implements CanActivate {
  constructor(@Inject(RateLimitService) private readonly limits: RateLimitService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<ApiRequest>();
    this.limits.checkIp(req.ip ?? 'unknown');
    return true;
  }
}

/**
 * Session + CSRF guard, global. Order of checks: session (401), then for unsafe methods the Origin header
 * must equal PUBLIC_ORIGIN and X-CSRF-Token must match the session's token (403 CSRF_REJECTED).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ApiRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC, [context.getHandler(), context.getClass()]) === true;
    const skipCsrf = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF, [context.getHandler(), context.getClass()]) === true;

    const token = parseCookie(req.headers.cookie, SESSION_COOKIE);
    if (token === null) {
      if (isPublic) return true;
      throw new DomainError('UNAUTHENTICATED', 'Authentication required.');
    }
    try {
      req.auth = await this.sessions.authenticate(token);
    } catch (e) {
      if (isPublic) return true;
      throw e;
    }

    if (!SAFE_METHODS.has(req.method) && !skipCsrf) {
      const origin = req.headers.origin;
      const csrf = req.headers['x-csrf-token'];
      if (origin !== this.config.publicOrigin || typeof csrf !== 'string' || !safeEqual(csrf, req.auth.csrfToken)) {
        throw new DomainError('CSRF_REJECTED', 'The request was rejected by CSRF protection.');
      }
    }
    return true;
  }
}
