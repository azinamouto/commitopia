// TEST-ONLY identity. This file is the only place a session can be minted without GitHub, and it is
// loaded by app.factory.ts only when AUTH_TEST_IDENTITY_ENABLED=true AND the build is not a production
// build. Three independent barriers keep it out of production:
//   1. loadConfig() refuses to boot with AUTH_TEST_IDENTITY_ENABLED=true and NODE_ENV=production;
//   2. app.factory.ts never imports this file when NODE_ENV=production;
//   3. the production bundle (scripts/build.mjs) is built with __TEST_IDENTITY_AVAILABLE__=false, so the
//      import is removed at build time; a test greps dist/ to prove it.
// Sessions created here belong to users whose username starts with `test_` and report testIdentity=true.
import { Body, Controller, HttpCode, Inject, Module, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public, SkipCsrf } from '../auth/auth.guard';
import { SessionService, sessionCookie, TEST_USER_PREFIX } from '../auth/session.service';
import { DomainError } from '../common/domain-error';
import type { ApiRequest } from '../common/request-context';
import { CityService } from '../city/city.service';
import { PrismaService } from '../database/prisma.service';
import type { SessionDto } from '../contracts';

const NAME = /^[a-z0-9_-]{3,32}$/;

@Controller('test')
export class TestIdentityController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CityService) private readonly cities: CityService,
  ) {}

  @Public()
  @SkipCsrf()
  @Post('session')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: ApiRequest, @Res({ passthrough: true }) res: Response): Promise<SessionDto> {
    const b = body as { username?: unknown } | null;
    const keys = b && typeof b === 'object' ? Object.keys(b) : [];
    if (!b || typeof b !== 'object' || keys.length !== 1 || typeof b.username !== 'string' || !NAME.test(b.username)) {
      throw new DomainError('VALIDATION_FAILED', 'The request is not valid.', { details: [{ path: 'username', issue: 'must match [a-z0-9_-]{3,32}' }] });
    }
    const username = `${TEST_USER_PREFIX}${b.username}`;
    const user = await this.prisma.user.upsert({ where: { username }, create: { username, displayName: b.username }, update: {} });
    await this.cities.ensureCity(user.id, b.username);
    const s = await this.sessions.create(user.id, req.headers['user-agent']);
    res.setHeader('Set-Cookie', sessionCookie(s.token, s.maxAgeSeconds));
    return {
      authenticated: true,
      csrfToken: s.csrfToken,
      user: { id: user.id, displayName: user.displayName, avatarUrl: null },
      github: { linked: false },
      testIdentity: true,
    };
  }
}

@Module({ controllers: [TestIdentityController] })
export class TestIdentityModule {}
