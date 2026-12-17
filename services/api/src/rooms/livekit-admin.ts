import type { Env } from '@watchalong/config';
import { RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import type { MediaAdmin } from './media-admin.js';

/** LiveKit room service: the HTTP API lives on the same host as the signalling WebSocket. */
export function liveKitAdmin(env: Env): MediaAdmin {
  const client = new RoomServiceClient(
    env.LIVEKIT_URL.replace(/^ws/, 'http'),
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_API_SECRET,
  );

  const muteMic = async (roomId: string, identity: string) => {
    const participant = await client.getParticipant(roomId, identity).catch(() => null);
    if (participant === null) return;
    for (const track of participant.tracks) {
      if (track.source === TrackSource.MICROPHONE && !track.muted) {
        await client.mutePublishedTrack(roomId, identity, track.sid, true);
      }
    }
  };

  return {
    mute: muteMic,
    async muteAll(roomId, exceptUserId) {
      const participants = await client.listParticipants(roomId).catch(() => []);
      await Promise.all(
        participants
          .filter((p) => p.identity !== exceptUserId)
          .map((p) => muteMic(roomId, p.identity)),
      );
    },
    async remove(roomId, userId) {
      // Not in the call (or the room already ended): nothing to drop.
      await client.removeParticipant(roomId, userId).catch(() => undefined);
    },
  };
}
