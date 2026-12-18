export { createDb } from './client.js';
export type { CreateDbOptions, Db } from './client.js';
export { isNotFound, isUniqueViolation, retryOnUniqueViolation } from './errors.js';
export { AuditRepository } from './repositories/audit.js';
export type { AuditAction, AuditData, AuditEntry, AuditJson } from './repositories/audit.js';
export { AttachmentMismatchError, MAX_PAGE, MessagesRepository } from './repositories/messages.js';
export type {
  GifData,
  LinkPreviewData,
  MessageRecord,
  NewMessage,
} from './repositories/messages.js';
export { RoomsRepository } from './repositories/rooms.js';
export type { NewRoom } from './repositories/rooms.js';
export { SessionsRepository } from './repositories/sessions.js';
export type { NewSession, RotateResult } from './repositories/sessions.js';
export { GUEST_TTL_MS, UsersRepository } from './repositories/users.js';
export type { IdentityInput, RandomBytes } from './repositories/users.js';
export { ReportsRepository } from './repositories/reports.js';
export { TitlesRepository } from './repositories/titles.js';
export { WatchlistsRepository } from './repositories/watchlists.js';
export { TasteRepository } from './repositories/taste.js';
export type { FeedbackSignal, StoredEmbedding, TasteSignal } from './repositories/taste.js';
export { PartiesRepository, REMINDER_LEAD_MS } from './repositories/parties.js';
export type {
  NewParty,
  PartyRecord,
  Recipient,
  ReminderKind,
  RsvpStatus,
} from './repositories/parties.js';
export { MAX_PUSH_PER_USER, PushRepository } from './repositories/push.js';
export type { PushTarget } from './repositories/push.js';
export type {
  ItemProgress,
  ItemRecord,
  ItemStatus,
  ListSummary,
  NewItem,
} from './repositories/watchlists.js';
export type {
  Availability,
  CastMember,
  CountryAvailability,
  ImdbRatingRow,
  ProviderOffer,
  TitleInput,
  TitleMetadata,
  TitleType,
  TitleWithRatings,
} from './repositories/titles.js';
export type { OpenReport, ReportReason } from './repositories/reports.js';
export { USERNAME_PATTERN, normalizeEmail, usernameBase, withSuffix } from './usernames.js';
export { Prisma } from './generated/client.js';
export type {
  Attachment,
  AuditLog,
  AuthIdentity,
  AuthProvider,
  Friendship,
  FriendshipStatus,
  Message,
  MessageKind,
  MessageReaction,
  MessageReport,
  PartyRsvp,
  Poll,
  PollVote,
  PushSubscription,
  StreamDestination,
  RoomJoinRequest,
  Room,
  RoomAccess,
  RoomMember,
  RoomRole,
  RoomType,
  Session,
  Title,
  TitleEmbedding,
  TitleFeedback,
  TitleRating,
  User,
  Watchlist,
  WatchlistItem,
  WatchlistVote,
  WatchParty,
} from './generated/client.js';
