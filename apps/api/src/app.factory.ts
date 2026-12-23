import 'reflect-metadata';
import type { INestApplication, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, type AppOptions } from './app.module';
import { StructuredLogger } from './common/logger';
import { requestContext } from './common/request-context';
import type { AppConfig } from './config/config';

/** Replaced by `false` in the production bundle (scripts/build.mjs), which removes the test identity import. */
declare const __TEST_IDENTITY_AVAILABLE__: boolean | undefined;

export async function createApp(config: AppConfig, options: AppOptions = {}): Promise<INestApplication> {
  const logger = options.logger ?? new StructuredLogger();
  const extraModules: Type<unknown>[] = [...(options.extraModules ?? [])];

  if ((typeof __TEST_IDENTITY_AVAILABLE__ === 'undefined' || __TEST_IDENTITY_AVAILABLE__) && config.authTestIdentityEnabled && config.nodeEnv !== 'production') {
    const m = await import('./test-identity/test-identity.module');
    extraModules.push(m.TestIdentityModule);
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config, { ...options, logger, extraModules }), {
    logger,
    bodyParser: false,
  });
  app.disable('x-powered-by');
  app.use(requestContext(logger));
  app.useBodyParser('json', { limit: '256kb' });
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready'] });
  await app.init();
  return app;
}
