import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DomainError } from '../common/domain-error';
import { RateLimitService } from '../common/rate-limit';
import type { ApiRequest } from '../common/request-context';
import { idempotencyKeyFrom, objectIdParam, requestHash, unwrap } from '../common/validation';
import {
  parseImportLayout,
  parseMoveBuilding,
  parsePlaceBuilding,
  parseRevisionOnly,
  parseRotateBuilding,
  type CityDto,
  type CitySnapshotDto,
  type CommandResultDto,
  type ImportLayoutResultDto,
} from '../contracts';
import { BUILDING_DEFINITIONS } from '../shared/game-rules';
import { CityService, type CommandInput, type CommandReply } from './city.service';

const KNOWN_IDS: ReadonlySet<string> = new Set(Object.keys(BUILDING_DEFINITIONS));
const CITY_NAME = /^[A-Za-z0-9][A-Za-z0-9 '-]{1,30}[A-Za-z0-9]$/;

function authOf(req: ApiRequest): string {
  if (!req.auth) throw new DomainError('UNAUTHENTICATED', 'Authentication required.');
  return req.auth.userId;
}

/** The city is always taken from the session. No route accepts a city id. */
@Controller('city')
export class CityController {
  constructor(
    @Inject(CityService) private readonly city: CityService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {}

  @Get()
  snapshot(@Req() req: ApiRequest): Promise<CitySnapshotDto> {
    return this.city.snapshot(authOf(req));
  }

  @Patch('settings')
  async settings(@Req() req: ApiRequest, @Body() body: unknown): Promise<CityDto> {
    const userId = authOf(req);
    const issues: Array<{ path: string; issue: string }> = [];
    const b = body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    if (!b) throw new DomainError('VALIDATION_FAILED', 'The request is not valid.', { details: [{ path: '', issue: 'body must be an object' }] });
    for (const k of Object.keys(b)) if (k !== 'name' && k !== 'isPublic') issues.push({ path: k, issue: 'unknown field' });
    const patch: { name?: string; isPublic?: boolean } = {};
    if (b.name !== undefined) {
      const name = typeof b.name === 'string' ? b.name.trim() : '';
      if (!CITY_NAME.test(name) || /https?:|www\.|[<>]/i.test(name)) issues.push({ path: 'name', issue: '3 to 32 letters, digits, spaces, apostrophes or hyphens' });
      else patch.name = name;
    }
    if (b.isPublic !== undefined) {
      if (typeof b.isPublic !== 'boolean') issues.push({ path: 'isPublic', issue: 'must be a boolean' });
      else patch.isPublic = b.isPublic;
    }
    if (Object.keys(b).length === 0) issues.push({ path: '', issue: 'nothing to update' });
    if (issues.length > 0) throw new DomainError('VALIDATION_FAILED', 'The request is not valid.', { details: issues });
    return this.city.updateSettings(userId, patch);
  }

  @Post('buildings')
  async place(@Req() req: ApiRequest, @Res({ passthrough: true }) res: Response, @Body() body: unknown): Promise<CommandResultDto> {
    const input = this.input(req, 201, 'POST /city/buildings', body);
    const v = unwrap(parsePlaceBuilding(body, KNOWN_IDS));
    return this.reply(res, await this.city.placeBuilding({ ...input, expectedRevision: v.expectedRevision }, v));
  }

  @Patch('buildings/:id/move')
  async move(@Req() req: ApiRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string, @Body() body: unknown): Promise<CommandResultDto> {
    const bid = objectIdParam(id);
    const input = this.input(req, 200, `PATCH /city/buildings/${bid}/move`, body);
    const v = unwrap(parseMoveBuilding(body));
    return this.reply(res, await this.city.moveBuilding({ ...input, expectedRevision: v.expectedRevision }, bid, v));
  }

  @Patch('buildings/:id/rotate')
  async rotate(@Req() req: ApiRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string, @Body() body: unknown): Promise<CommandResultDto> {
    const bid = objectIdParam(id);
    const input = this.input(req, 200, `PATCH /city/buildings/${bid}/rotate`, body);
    const v = unwrap(parseRotateBuilding(body));
    return this.reply(res, await this.city.rotateBuilding({ ...input, expectedRevision: v.expectedRevision }, bid, v.rotation));
  }

  @Post('buildings/:id/upgrade')
  @HttpCode(200)
  async upgrade(@Req() req: ApiRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string, @Body() body: unknown): Promise<CommandResultDto> {
    const bid = objectIdParam(id);
    const input = this.input(req, 200, `POST /city/buildings/${bid}/upgrade`, body);
    const v = unwrap(parseRevisionOnly(body));
    return this.reply(res, await this.city.upgradeBuilding({ ...input, expectedRevision: v.expectedRevision }, bid));
  }

  @Delete('buildings/:id')
  async demolish(@Req() req: ApiRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string, @Body() body: unknown): Promise<CommandResultDto> {
    const bid = objectIdParam(id);
    const input = this.input(req, 200, `DELETE /city/buildings/${bid}`, body);
    const v = unwrap(parseRevisionOnly(body));
    return this.reply(res, await this.city.demolishBuilding({ ...input, expectedRevision: v.expectedRevision }, bid));
  }

  @Post('expand')
  @HttpCode(200)
  async expand(@Req() req: ApiRequest, @Res({ passthrough: true }) res: Response, @Body() body: unknown): Promise<CommandResultDto> {
    const input = this.input(req, 200, 'POST /city/expand', body);
    const v = unwrap(parseRevisionOnly(body));
    return this.reply(res, await this.city.expandCity({ ...input, expectedRevision: v.expectedRevision }));
  }

  @Post('import-layout')
  @HttpCode(200)
  async importLayout(@Req() req: ApiRequest, @Res({ passthrough: true }) res: Response, @Body() body: unknown): Promise<ImportLayoutResultDto> {
    const input = this.input(req, 200, 'POST /city/import-layout', body);
    const v = unwrap(parseImportLayout(body, KNOWN_IDS));
    return this.reply(res, await this.city.importLayout({ ...input, expectedRevision: v.expectedRevision }, v.placements));
  }

  /** Auth is already enforced by the guard. Checks the per-user command rate limit and the idempotency header. */
  private input(req: ApiRequest, successStatus: number, route: string, body: unknown): CommandInput {
    const userId = authOf(req);
    this.limits.checkCommand(userId);
    const key = idempotencyKeyFrom(req.headers['idempotency-key']);
    return { userId, idempotencyKey: key, requestHash: requestHash(route.split(' ')[0]!, route.split(' ')[1]!, body), expectedRevision: 0, successStatus };
  }

  private reply<T>(res: Response, r: CommandReply<T>): T {
    if (r.replayed) res.setHeader('Idempotent-Replay', 'true');
    return r.body;
  }
}
