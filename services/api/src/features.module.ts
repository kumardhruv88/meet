import { Module } from '@nestjs/common';
import { RoomsController } from './rooms/rooms.controller.js';
import { RoomsService } from './rooms/rooms.service.js';
import { FriendsService } from './users/friends.service.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';

/** Users, friends and rooms (steps 1.4–1.5). */
@Module({
  controllers: [UsersController, RoomsController],
  providers: [UsersService, FriendsService, RoomsService],
})
export class FeaturesModule {}
