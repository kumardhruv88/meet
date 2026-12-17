import { Module } from '@nestjs/common';
import { RealtimeGateway } from './realtime/gateway.js';
import { RoomsController } from './rooms/rooms.controller.js';
import { RoomsService } from './rooms/rooms.service.js';
import { FriendsService } from './users/friends.service.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';

/** Users, friends, rooms and the realtime gateway (steps 1.4–1.6). */
@Module({
  controllers: [UsersController, RoomsController],
  providers: [UsersService, FriendsService, RoomsService, RealtimeGateway],
})
export class FeaturesModule {}
