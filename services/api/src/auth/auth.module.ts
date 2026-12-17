import { Module, type DynamicModule } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { ENV } from '../tokens.js';
import { AccessTokens } from './access-tokens.js';
import { AuthController, MeController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthGuard, AuthRateLimitGuard } from './guards.js';

@Module({})
export class AuthModule {
  static forRoot(): DynamicModule {
    return {
      module: AuthModule,
      controllers: [AuthController, MeController],
      providers: [
        {
          provide: AccessTokens,
          useFactory: (env: Env) => AccessTokens.create(env.JWT_PRIVATE_KEY),
          inject: [ENV],
        },
        AuthService,
        AuthGuard,
        AuthRateLimitGuard,
      ],
      exports: [AccessTokens, AuthGuard],
    };
  }
}
