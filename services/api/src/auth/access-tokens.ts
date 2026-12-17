import {
  SignJWT,
  exportJWK,
  generateKeyPair,
  importPKCS8,
  jwtVerify,
  type CryptoKey,
  type JWK,
} from 'jose';
import { createPublicKey, type KeyObject } from 'node:crypto';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ISSUER = 'watchalong';
const AUDIENCE = 'watchalong-api';
const ALG = 'ES256';

export interface AccessClaims {
  /** User ID. */
  sub: string;
  guest: boolean;
}

/** Signs and verifies short-lived ES256 access tokens. */
export class AccessTokens {
  private constructor(
    private readonly privateKey: CryptoKey,
    private readonly publicKey: CryptoKey | KeyObject,
    readonly jwk: JWK,
  ) {}

  /** From a PKCS#8 PEM (literal `\n` allowed, as env vars often carry), or a fresh dev key. */
  static async create(pem: string | undefined): Promise<AccessTokens> {
    if (pem === undefined) {
      const { privateKey, publicKey } = await generateKeyPair(ALG, { extractable: true });
      return new AccessTokens(privateKey, publicKey, await exportJWK(publicKey));
    }
    const normalized = pem.replaceAll('\\n', '\n');
    const privateKey = await importPKCS8(normalized, ALG, { extractable: false });
    const publicKey = createPublicKey(normalized);
    return new AccessTokens(privateKey, publicKey, publicKey.export({ format: 'jwk' }));
  }

  sign(claims: AccessClaims, now = Date.now()): Promise<string> {
    const iat = Math.floor(now / 1000);
    return new SignJWT({ guest: claims.guest })
      .setProtectedHeader({ alg: ALG })
      .setSubject(claims.sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(iat)
      .setExpirationTime(iat + ACCESS_TOKEN_TTL_SECONDS)
      .sign(this.privateKey);
  }

  /** Returns the claims, or null for any invalid, expired or foreign token. */
  async verify(token: string, now = Date.now()): Promise<AccessClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.publicKey, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: [ALG],
        currentDate: new Date(now),
      });
      if (typeof payload.sub !== 'string') return null;
      return { sub: payload.sub, guest: payload.guest === true };
    } catch {
      return null;
    }
  }
}
