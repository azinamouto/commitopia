// `npm run db:seed`. Reads DATABASE_URL (the runtime role has the DML rights the seed needs).
import { PrismaClient } from '@prisma/client';
import { seedCatalog } from './seed';

const url = process.env.DATABASE_URL;
if (!url) {
  process.stderr.write('DATABASE_URL is required\n');
  process.exit(2);
}
const prisma = new PrismaClient({ datasources: { db: { url } } });
seedCatalog(prisma)
  .then((r) => process.stdout.write(`seeded ${r.buildings} building definitions, ${r.achievements} achievements\n`))
  .catch((e: unknown) => {
    process.stderr.write(`seed failed: ${e instanceof Error ? e.name : 'error'}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
