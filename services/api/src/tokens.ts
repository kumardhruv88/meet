/** Dependency-injection tokens. Every injection names its token explicitly so
 * the app never relies on emitted decorator metadata (tests run through Vite). */
export const ENV = Symbol('ENV');
export const READINESS_CHECKS = Symbol('READINESS_CHECKS');
export const DB = Symbol('DB');
export const KV = Symbol('KV');
export const MAILER = Symbol('MAILER');
export const FETCH = Symbol('FETCH');
export const BUS = Symbol('BUS');
export const MEDIA = Symbol('MEDIA');
export const STORAGE = Symbol('STORAGE');
export const METRICS = Symbol('METRICS');
