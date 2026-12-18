import type { Env } from '@watchalong/config';
import {
  EgressClient,
  EgressStatus,
  EncodingOptionsPreset,
  RoomServiceClient,
  StreamOutput,
  StreamProtocol,
  TrackSource,
  WebhookReceiver,
} from 'livekit-server-sdk';
import type { EgressUpdate, MediaAdmin } from './media-admin.js';

/** `StreamInfo.Status` from the LiveKit protocol (not re-exported by the SDK). */
const STREAM_ACTIVE = 0;
const STREAM_FAILED = 2;
const streamState = (status: number) =>
  status === STREAM_ACTIVE ? 'live' : status === STREAM_FAILED ? 'failed' : 'stopped';

/** LiveKit room service: the HTTP API lives on the same host as the signalling WebSocket. */
export function liveKitAdmin(env: Env): MediaAdmin {
  const host = env.LIVEKIT_URL.replace(/^ws/, 'http');
  const client = new RoomServiceClient(host, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  const egress = new EgressClient(host, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  const webhooks = new WebhookReceiver(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);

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
    async startStream(roomId, userId, urls, quality) {
      const participant = await client.getParticipant(roomId, userId);
      const video = participant.tracks.find((t) => t.source === TrackSource.SCREEN_SHARE);
      const audio = participant.tracks.find((t) => t.source === TrackSource.SCREEN_SHARE_AUDIO);
      if (video === undefined) throw new Error('nothing is being shared');
      // H.264 + AAC is what RTMP ingest expects; Opus is transcoded, which is cheap.
      const info = await egress.startTrackCompositeEgress(
        roomId,
        new StreamOutput({ protocol: StreamProtocol.RTMP, urls }),
        {
          videoTrackId: video.sid,
          ...(audio === undefined ? {} : { audioTrackId: audio.sid }),
          encodingOptions:
            quality === '1080p60'
              ? EncodingOptionsPreset.H264_1080P_60
              : EncodingOptionsPreset.H264_720P_60,
        },
      );
      return info.egressId;
    },
    async updateStream(egressId, add, remove) {
      await egress.updateStream(egressId, add, remove);
    },
    async stopStream(egressId) {
      await egress.stopEgress(egressId).catch(() => undefined);
    },
    async receiveWebhook(body, authorization) {
      const event = await webhooks.receive(body, authorization).catch(() => null);
      const info = event?.egressInfo;
      if (info === undefined) return null;
      const state: EgressUpdate['state'] =
        info.status === EgressStatus.EGRESS_STARTING
          ? 'starting'
          : info.status === EgressStatus.EGRESS_ACTIVE
            ? 'active'
            : info.status === EgressStatus.EGRESS_FAILED ||
                info.status === EgressStatus.EGRESS_ABORTED
              ? 'failed'
              : 'ended';
      return {
        egressId: info.egressId,
        state,
        ...(info.error === '' ? {} : { error: info.error }),
        streams: info.streamResults.map((s) => ({
          url: s.url,
          state: streamState(s.status),
          ...(s.error === '' ? {} : { error: s.error }),
        })),
      };
    },
  };
}
