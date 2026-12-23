import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock';
import { DomainError } from '../common/domain-error';
import type { AuthContext } from '../common/request-context';
import { CONFIG, type AppConfig } from '../config/config';
import { PrismaService } from '../database/prisma.service';

export const SESSION_COOKIE = '__Host-commitopia_session';
export const TEST_USER_PREFIX = 'test_';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function csrfTokenFor(sessionId: string, csrfSecret: string): string {
  return createHmac('sha256', csrfSecret).update(sessionId).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

/** Cookie flags are fixed (SEC-01): HttpOnly, Secure, SameSite=Lax, Path=/, no Domain (the __Host- prefix requires it). */
export function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

const TOUCH_INTERVAL_MS = 60_000;

@Injectable()
export class SessionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The database stores only SHA-256(token). The raw token exists in the Set-Cookie header and nowhere else. */
  async create(userId: string, userAgent?: string): Promise<{ token: string; sessionId: string; csrfToken: string; maxAgeSeconds: number }> {
    const now = this.clock.now();
    const token = randomBytes(32).toString('base64url');
    const csrfSecret = randomBytes(32).toString('base64url');
    const session = await this.prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        csrfSecret,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + this.config.sessionTtlSeconds * 1000),
        userAgent: userAgent?.slice(0, 200) ?? null,
      },
    });
    return { token, sessionId: session.id, csrfToken: csrfTokenFor(session.id, csrfSecret), maxAgeSeconds: this.config.sessionTtlSeconds };
  }

  async authenticate(token: string): Promise<AuthContext> {
    const session = await this.prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
    if (!session || session.user.deletedAt) throw new DomainError('UNAUTHENTICATED', 'Authentication required.');
    const now = this.clock.now();
    if (session.revokedAt || session.expiresAt.getTime() <= now.getTime()) {
      throw new DomainError('SESSION_EXPIRED', 'Your session has expired. Sign in again.');
    }
    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
    }
    return {
      userId: session.userId,
      sessionId: session.id,
      username: session.user.username,
      csrfToken: csrfTokenFor(session.id, session.csrfSecret),
      testIdentity: session.user.username.startsWith(TEST_USER_PREFIX),
    };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: this.clock.now() } });
  }
}
