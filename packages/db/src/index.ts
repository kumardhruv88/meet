export { createDb } from './client.js';
export type { CreateDbOptions, Db } from './client.js';
export { isNotFound, isUniqueViolation, retryOnUniqueViolation } from './errors.js';
export { AuditRepository } from './repositories/audit.js';
export type { AuditAction, AuditData, AuditEntry, AuditJson } from './repositories/audit.js';
export { RoomsRepository } from './repositories/rooms.js';
export type { NewRoom } from './repositories/rooms.js';
export { SessionsRepository } from './repositories/sessions.js';
export type { NewSession, RotateResult } from './repositories/sessions.js';
export { GUEST_TTL_MS, UsersRepository } from './repositories/users.js';
export type { IdentityInput, RandomBytes } from './repositories/users.js';
export { USERNAME_PATTERN, normalizeEmail, usernameBase, withSuffix } from './usernames.js';
export { Prisma } from './generated/client.js';
export type {
  AuditLog,
  AuthIdentity,
  AuthProvider,
  Friendship,
  FriendshipStatus,
  RoomJoinRequest,
  Room,
  RoomAccess,
  RoomMember,
  RoomRole,
  RoomType,
  Session,
  User,
} from './generated/client.js';
