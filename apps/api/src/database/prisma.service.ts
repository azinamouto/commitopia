import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { CONFIG, type AppConfig } from '../config/config';

/** Owns the connection pool. The runtime connects as the DML-only role (DATABASE_URL). */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(CONFIG) config: AppConfig) {
    super({ datasources: { db: { url: config.databaseUrl } }, log: [] });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
