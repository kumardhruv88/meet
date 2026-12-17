import { Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { Env } from '@watchalong/config';
import { LoggerModule } from 'nestjs-pino';
import { ProblemFilter } from './common/problem.filter.js';
import { HealthController } from './health/health.controller.js';
import type { ReadinessCheck } from './health/readiness.js';
import { loggerOptions } from './logger.js';
import { ENV, READINESS_CHECKS } from './tokens.js';

export interface AppModuleOptions {
  env: Env;
  readinessChecks: readonly ReadinessCheck[];
  /** Extra modules (feature modules, or test-only controllers). */
  imports?: DynamicModule['imports'];
}

@Module({})
export class AppModule {
  static forRoot({ env, readinessChecks, imports = [] }: AppModuleOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [LoggerModule.forRoot(loggerOptions(env)), ...imports],
      controllers: [HealthController],
      providers: [
        { provide: ENV, useValue: env },
        { provide: READINESS_CHECKS, useValue: readinessChecks },
        { provide: APP_FILTER, useClass: ProblemFilter },
      ],
    };
  }
}
