import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from '../auth/auth.guard';
import { DomainError } from '../common/domain-error';
import { PrismaService } from '../database/prisma.service';
import { GAME_RULES_VERSION } from '../shared/game-rules';

/** Unversioned on purpose: infrastructure probes. */
@Controller('health')
export class HealthController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Public()
  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** 200 when the database answers and the catalog for GAME_RULES_VERSION is seeded. Never reveals why it is not. */
  @Public()
  @Get('ready')
  async ready(): Promise<{ status: 'ok' }> {
    try {
      const count = await this.prisma.buildingDefinition.count({ where: { rulesVersion: GAME_RULES_VERSION } });
      if (count === 0) throw new Error('catalog not seeded');
    } catch {
      throw new DomainError('SERVICE_UNAVAILABLE', 'Not ready.');
    }
    return { status: 'ok' };
  }
}
