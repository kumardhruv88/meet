import { Module } from '@nestjs/common';
import { CatalogController, DiscoverController } from './catalog/catalog.controller.js';
import { CatalogService } from './catalog/catalog.service.js';
import { ChatController } from './chat/chat.controller.js';
import { ChatService } from './chat/chat.service.js';
import { GamesController } from './games/games.controller.js';
import { GamesService } from './games/games.service.js';
import {
  LiveKitWebhookController,
  RoomLiveController,
  StreamDestinationsController,
} from './live/live.controller.js';
import { LiveService } from './live/live.service.js';
import { PartiesController } from './parties/parties.controller.js';
import { PartiesService } from './parties/parties.service.js';
import { PushController } from './push/push.controller.js';
import { PushService } from './push/push.service.js';
import { RealtimeGateway } from './realtime/gateway.js';
import { RecsController } from './recs/recs.controller.js';
import { RecsService } from './recs/recs.service.js';
import { SyncService } from './realtime/sync.service.js';
import { RoomsController } from './rooms/rooms.controller.js';
import { RoomsService } from './rooms/rooms.service.js';
import { SourcesController } from './sources/sources.controller.js';
import { FriendsService } from './users/friends.service.js';
import { TelemetryController } from './telemetry/telemetry.controller.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';
import { WatchlistController } from './watchlist/watchlist.controller.js';
import { WatchlistService } from './watchlist/watchlist.service.js';

/** Users, friends, rooms, chat and the realtime gateway (steps 1.4–1.6, 3.1). */
@Module({
  controllers: [
    UsersController,
    RoomsController,
    ChatController,
    SourcesController,
    CatalogController,
    DiscoverController,
    WatchlistController,
    RecsController,
    PartiesController,
    PushController,
    GamesController,
    StreamDestinationsController,
    RoomLiveController,
    LiveKitWebhookController,
    TelemetryController,
  ],
  providers: [
    UsersService,
    FriendsService,
    RoomsService,
    ChatService,
    SyncService,
    RealtimeGateway,
    CatalogService,
    WatchlistService,
    RecsService,
    PartiesService,
    PushService,
    GamesService,
    LiveService,
  ],
})
export class FeaturesModule {}
