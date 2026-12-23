import { Controller, Get, Header, Inject, Param } from '@nestjs/common';
import { Public } from '../auth/auth.guard';
import { CityService } from '../city/city.service';
import { DomainError } from '../common/domain-error';
import type { PublicTownDto } from '../contracts';

const SLUG = /^[a-z0-9][a-z0-9-]{0,60}$/;

@Controller('towns')
export class TownsController {
  constructor(@Inject(CityService) private readonly city: CityService) {}

  @Public()
  @Get(':slug')
  @Header('Cache-Control', 'private, max-age=30')
  town(@Param('slug') slug: string): Promise<PublicTownDto> {
    // A malformed slug answers exactly like a missing or private one.
    if (!SLUG.test(slug)) throw new DomainError('NOT_FOUND', 'Not found.');
    return this.city.publicTown(slug);
  }
}
