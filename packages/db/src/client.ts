import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';

export type Db = PrismaClient;

export interface CreateDbOptions {
  /** Connections per process. Neon's pooler multiplexes these; keep it small. */
  max?: number;
  /** Postgres schema (tests isolate each file in its own schema). */
  schema?: string;
  onPoolError?: (error: Error) => void;
}

/**
 * Creates the one Prisma client a process should use. Pass the pooled URL
 * (`DATABASE_URL`) at runtime; migrations use the direct URL via prisma.config.ts.
 */
export function createDb(url: string, options: CreateDbOptions = {}): Db {
  const adapter = new PrismaPg(
    {
      connectionString: url,
      max: options.max ?? 5,
      connectionTimeoutMillis: 5_000,
      // Raw SQL names tables without a schema, so it must resolve inside the same one.
      ...(options.schema === undefined ? {} : { options: `-c search_path="${options.schema}"` }),
    },
    {
      ...(options.schema === undefined ? {} : { schema: options.schema }),
      ...(options.onPoolError === undefined ? {} : { onPoolError: options.onPoolError }),
    },
  );
  return new PrismaClient({ adapter });
}
