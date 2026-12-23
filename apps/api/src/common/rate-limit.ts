import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from './clock';
import { DomainError } from './domain-error';

/**
 * Fixed-window counter. shortcut: in-process counters are correct for ONE API instance only; a second
 * instance needs a shared store (docs/backend/08 "Triggers for more infrastructure").
 */
export class FixedWindowLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly nowMs: () => number,
  ) {}

  /** Returns 0 when allowed, otherwise the whole seconds until the window resets. */
  hit(key: string): number {
    const now = this.nowMs();
    if (this.windows.size > 10_000) {
      for (const [k, w] of this.windows) if (now - w.start >= this.windowMs) this.windows.delete(k);
    }
    const w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs) {
      this.windows.set(key, { start: now, count: 1 });
      return 0;
    }
    if (w.count < this.limit) {
      w.count += 1;
      return 0;
    }
    return Math.max(1, Math.ceil((w.start + this.windowMs - now) / 1000));
  }
}

export const RATE_LIMITS = Symbol('RATE_LIMITS');
export interface RateLimitSettings {
  perIpPerMinute: number;
  commandsPerUserPerMinute: number;
}
export const DEFAULT_RATE_LIMITS: RateLimitSettings = { perIpPerMinute: 120, commandsPerUserPerMinute: 60 };

@Injectable()
export class RateLimitService {
  private readonly ip: FixedWindowLimiter;
  private readonly commands: FixedWindowLimiter;

  constructor(
    @Inject(CLOCK) clock: Clock,
    @Inject(RATE_LIMITS) settings: RateLimitSettings,
  ) {
    const now = () => clock.now().getTime();
    this.ip = new FixedWindowLimiter(settings.perIpPerMinute, 60_000, now);
    this.commands = new FixedWindowLimiter(settings.commandsPerUserPerMinute, 60_000, now);
  }

  checkIp(ip: string): void {
    this.throwIf(this.ip.hit(ip));
  }

  checkCommand(userId: string): void {
    this.throwIf(this.commands.hit(userId));
  }

  private throwIf(retryAfterSeconds: number): void {
    if (retryAfterSeconds > 0) throw new DomainError('RATE_LIMITED', 'Too many requests. Try again shortly.', { retryAfterSeconds });
  }
}
