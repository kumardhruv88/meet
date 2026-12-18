import { Global, Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import type { Env } from '@watchalong/config';
import type { Db } from '@watchalong/db';
import { LoggerModule } from 'nestjs-pino';
import { AuthModule } from './auth/auth.module.js';
import type { FetchFn } from './auth/oauth.js';
import { ProblemFilter } from './common/problem.filter.js';
import { RateLimitGuard } from './common/rate-limit.js';
import { DatabaseModule } from './database.module.js';
import { FeaturesModule } from './features.module.js';
import { HealthController } from './health/health.controller.js';
import type { ReadinessCheck } from './health/readiness.js';
import type { KeyValueStore } from './kv.js';
import { loggerOptions } from './logger.js';
import type { Mailer } from './mailer.js';
import type { RoomBus } from './realtime/room-bus.js';
import { storageFromEnv, type Storage } from './storage/storage.js';
import {
  BUS,
  ENV,
  FETCH,
  KV,
  MAILER,
  MEDIA,
  METRICS,
  READINESS_CHECKS,
  STORAGE,
} from './tokens.js';
import { Metrics } from './observability/metrics.js';
import { liveKitAdmin } from './rooms/livekit-admin.js';
import type { MediaAdmin } from './rooms/media-admin.js';

export interface AppModuleOptions {
  env: Env;
  db: Db;
  kv: KeyValueStore;
  mailer: Mailer;
  bus: RoomBus;
  /** Outbound HTTP (OAuth); defaults to global fetch. */
  fetch?: FetchFn;
  readinessChecks: readonly ReadinessCheck[];
  /** Live-call moderation; defaults to LiveKit's room service. */
  media?: MediaAdmin;
  /** Chat attachment files; defaults to what the environment configures. */
  storage?: Storage;
  /** Prometheus metrics; a fresh registry by default. */
  metrics?: Metrics;
  /** Extra modules (feature modules, or test-only controllers). */
  imports?: DynamicModule['imports'];
}

/** Process-wide dependencies every feature module may inject. */
@Global()
@Module({})
class CoreModule {
  static forRoot(options: AppModuleOptions): DynamicModule {
    const providers = [
      { provide: ENV, useValue: options.env },
      {
        provide: METRICS,
        useValue: options.metrics ?? new Metrics({ defaults: options.env.NODE_ENV !== 'test' }),
      },
      { provide: KV, useValue: options.kv },
      { provide: MAILER, useValue: options.mailer },
      { provide: BUS, useValue: options.bus },
      { provide: FETCH, useValue: options.fetch ?? globalThis.fetch },
      { provide: MEDIA, useValue: options.media ?? liveKitAdmin(options.env) },
      { provide: STORAGE, useValue: options.storage ?? storageFromEnv(options.env) },
    ];
    return { module: CoreModule, providers, exports: providers.map((p) => p.provide) };
  }
}

@Module({})
export class AppModule {
  static forRoot(options: AppModuleOptions): DynamicModule {
    const { env, db, readinessChecks, imports = [] } = options;
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot(loggerOptions(env)),
        CoreModule.forRoot(options),
        DatabaseModule.forRoot(db),
        AuthModule.forRoot(),
        FeaturesModule,
        ...imports,
      ],
      controllers: [HealthController],
      providers: [
        { provide: READINESS_CHECKS, useValue: readinessChecks },
        { provide: APP_FILTER, useClass: ProblemFilter },
        { provide: APP_GUARD, useClass: RateLimitGuard },
      ],
    };
  }
}
