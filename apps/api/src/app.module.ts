import { Global, Module, type DynamicModule, type Type } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth/auth.controller';
import { AuthGuard, IpRateLimitGuard } from './auth/auth.guard';
import { SessionService } from './auth/session.service';
import { CatalogController } from './catalog/catalog.controller';
import { CityController } from './city/city.controller';
import { CityService } from './city/city.service';
import { CLOCK, systemClock, type Clock } from './common/clock';
import { ApiExceptionFilter, LOGGER } from './common/exception.filter';
import { StructuredLogger } from './common/logger';
import { DEFAULT_RATE_LIMITS, RATE_LIMITS, RateLimitService, type RateLimitSettings } from './common/rate-limit';
import { CONFIG, type AppConfig } from './config/config';
import { TRANSACTION_PORT, LEDGER_GRANT_PORT, TREASURY_PORT } from './contracts';
import { PrismaService } from './database/prisma.service';
import { TransactionService } from './database/transaction.service';
import { HealthController } from './health/health.controller';
import { LedgerController } from './ledger/ledger.controller';
import { LedgerService } from './ledger/ledger.service';
import { TreasuryService } from './ledger/treasury.service';
import { TownsController } from './towns/towns.controller';

export interface AppOptions {
  clock?: Clock;
  logger?: StructuredLogger;
  rateLimits?: RateLimitSettings;
  /** Optional feature modules (the test identity module, the GitHub module of stream S5). */
  extraModules?: Type<unknown>[];
}

/** Shared providers. Global so feature modules added by other streams can inject the ports without imports. */
@Global()
@Module({})
export class CoreModule {
  static register(config: AppConfig, options: AppOptions): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: CLOCK, useValue: options.clock ?? systemClock },
        { provide: LOGGER, useValue: options.logger ?? new StructuredLogger() },
        { provide: RATE_LIMITS, useValue: options.rateLimits ?? DEFAULT_RATE_LIMITS },
        PrismaService,
        TransactionService,
        { provide: TRANSACTION_PORT, useExisting: TransactionService },
        LedgerService,
        { provide: LEDGER_GRANT_PORT, useExisting: LedgerService },
        TreasuryService,
        { provide: TREASURY_PORT, useExisting: TreasuryService },
        RateLimitService,
        SessionService,
        CityService,
      ],
      exports: [CONFIG, CLOCK, LOGGER, RATE_LIMITS, PrismaService, TransactionService, TRANSACTION_PORT, LedgerService, LEDGER_GRANT_PORT, TreasuryService, TREASURY_PORT, RateLimitService, SessionService, CityService],
    };
  }
}

@Module({})
export class AppModule {
  static register(config: AppConfig, options: AppOptions = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [CoreModule.register(config, options), ...(options.extraModules ?? [])],
      controllers: [HealthController, CatalogController, AuthController, CityController, LedgerController, TownsController],
      providers: [
        { provide: APP_GUARD, useClass: IpRateLimitGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    };
  }
}
