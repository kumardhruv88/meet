import type { Env } from '@watchalong/config';
import type { RoomRole } from '@watchalong/db';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import { can } from './permissions.js';

export const LIVEKIT_TOKEN_TTL = '6h';

export interface LiveKitJoin {
  url: string;
  token: string;
}

/**
 * Mints a LiveKit access token whose grants follow the room role: everyone can
 * talk and watch; screen sharing (movies, games) needs member+ unless the room
 * lets guests share; hosts and cohosts can moderate (mute, remove) in the SFU.
 */
export async function liveKitToken(
  env: Env,
  input: {
    roomId: string;
    userId: string;
    displayName: string;
    role: RoomRole;
    guestsCanShare: boolean;
  },
): Promise<LiveKitJoin> {
  const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: input.userId,
    name: input.displayName,
    ttl: LIVEKIT_TOKEN_TTL,
    metadata: JSON.stringify({ role: input.role }),
  });
  const canShare = can(input.role, 'media.screenShare') || input.guestsCanShare;
  token.addGrant({
    room: input.roomId,
    roomJoin: true,
    canSubscribe: true,
    canPublish: true,
    canPublishData: true,
    canPublishSources: [
      TrackSource.CAMERA,
      TrackSource.MICROPHONE,
      ...(canShare ? [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] : []),
    ],
    roomAdmin: can(input.role, 'member.remove'),
  });
  return { url: env.LIVEKIT_URL, token: await token.toJwt() };
}
