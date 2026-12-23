import { Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { SessionDto } from '../contracts';
import type { ApiRequest } from '../common/request-context';
import { DomainError } from '../common/domain-error';
import { PrismaService } from '../database/prisma.service';
import { Public } from './auth.guard';
import { SESSION_COOKIE, SessionService } from './session.service';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  /** Unauthenticated is a normal answer (200), so page loads do not log a console error. */
  @Public()
  @Get('session')
  async session(@Req() req: ApiRequest): Promise<SessionDto> {
    if (!req.auth) return { authenticated: false };
    const user = await this.prisma.user.findUnique({ where: { id: req.auth.userId } });
    if (!user) return { authenticated: false };
    return {
      authenticated: true,
      csrfToken: req.auth.csrfToken,
      user: { id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl },
      github: { linked: false },
      testIdentity: req.auth.testIdentity,
    };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: ApiRequest, @Res({ passthrough: true }) res: Response): Promise<void> {
    if (!req.auth) throw new DomainError('UNAUTHENTICATED', 'Authentication required.');
    await this.sessions.revoke(req.auth.sessionId);
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  }
}
