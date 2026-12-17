import { Global, Module, type DynamicModule } from '@nestjs/common';
import {
  AuditRepository,
  RoomsRepository,
  SessionsRepository,
  UsersRepository,
  type Db,
} from '@watchalong/db';
import { DB } from './tokens.js';

/**
 * Shares one Prisma client (one connection pool) and the repositories built on
 * it with every module. The client is created and closed by the caller
 * (main.ts or a test), so its lifetime is explicit.
 */
@Global()
@Module({})
export class DatabaseModule {
  static forRoot(db: Db): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [
        { provide: DB, useValue: db },
        { provide: AuditRepository, useFactory: (d: Db) => new AuditRepository(d), inject: [DB] },
        {
          provide: UsersRepository,
          useFactory: (d: Db, audit: AuditRepository) => new UsersRepository(d, audit),
          inject: [DB, AuditRepository],
        },
        {
          provide: SessionsRepository,
          useFactory: (d: Db) => new SessionsRepository(d),
          inject: [DB],
        },
        {
          provide: RoomsRepository,
          useFactory: (d: Db, audit: AuditRepository) => new RoomsRepository(d, audit),
          inject: [DB, AuditRepository],
        },
      ],
      exports: [DB, AuditRepository, UsersRepository, SessionsRepository, RoomsRepository],
    };
  }
}
