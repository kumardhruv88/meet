import { Global, Module, type DynamicModule } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { ENV } from '../tokens.js';
import { AccessTokens } from './access-tokens.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthGuard, AuthRateLimitGuard } from './guards.js';

/** Global so every feature module shares one signing key and one AuthGuard. */
@Global()
@Module({})
export class AuthModule {
  static forRoot(): DynamicModule {
    return {
      module: AuthModule,
      controllers: [AuthController],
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
