/**
 * Server-side control of the live call (the SFU). Clients cannot mute or drop each other, so
 * moderation goes through here. Production uses LiveKit's room service (livekit-admin.ts).
 */
export interface MediaAdmin {
  /** Mutes the participant's microphone. No-op when they are not in the call. */
  mute(roomId: string, userId: string): Promise<void>;
  /** Mutes every microphone in the call except `exceptUserId`'s. */
  muteAll(roomId: string, exceptUserId: string): Promise<void>;
  /** Drops the participant from the call now. */
  remove(roomId: string, userId: string): Promise<void>;
  /**
   * Pushes the participant's screen share (video + audio) to RTMP URLs through
   * Egress (docs/17 �2). Resolves the egress id; rejects when nothing is shared.
   */
  startStream(
    roomId: string,
    userId: string,
    urls: string[],
    quality: StreamQuality,
  ): Promise<string>;
  /** Adds or drops RTMP outputs of a running egress. */
  updateStream(egressId: string, add: string[], remove: string[]): Promise<void>;
  stopStream(egressId: string): Promise<void>;
  /** Verifies and decodes an SFU webhook; null when it is not an egress event or not signed. */
  receiveWebhook(body: string, authorization: string | undefined): Promise<EgressUpdate | null>;
}

export type StreamQuality = '720p60' | '1080p60';

export interface EgressUpdate {
  egressId: string;
  state: 'starting' | 'active' | 'ended' | 'failed';
  error?: string;
  /** Per-URL status, keyed by the RTMP URL. */
  streams: { url: string; state: 'live' | 'failed' | 'stopped'; error?: string }[];
}

export interface MediaAction {
  action: 'mute' | 'muteAll' | 'remove' | 'startStream' | 'updateStream' | 'stopStream';
  roomId: string;
  userId: string;
  urls?: string[];
}

/** Records calls instead of reaching an SFU (tests, and local runs without LiveKit). */
export class RecordingMediaAdmin implements MediaAdmin {
  readonly calls: MediaAction[] = [];
  mute(roomId: string, userId: string) {
    this.calls.push({ action: 'mute', roomId, userId });
    return Promise.resolve();
  }
  muteAll(roomId: string, exceptUserId: string) {
    this.calls.push({ action: 'muteAll', roomId, userId: exceptUserId });
    return Promise.resolve();
  }
  remove(roomId: string, userId: string) {
    this.calls.push({ action: 'remove', roomId, userId });
    return Promise.resolve();
  }
  /** Set to make the next `startStream` fail (nothing shared). */
  failNextStream = false;
  private egresses = 0;
  lastEgressId = '';
  startStream(roomId: string, userId: string, urls: string[]) {
    this.calls.push({ action: 'startStream', roomId, userId, urls });
    if (this.failNextStream) {
      this.failNextStream = false;
      return Promise.reject(new Error('no screen share'));
    }
    this.lastEgressId = `EG_${String(++this.egresses)}`;
    return Promise.resolve(this.lastEgressId);
  }
  updateStream(egressId: string, add: string[], remove: string[]) {
    this.calls.push({
      action: 'updateStream',
      roomId: egressId,
      userId: '',
      urls: [...add, ...remove.map((u) => `-${u}`)],
    });
    return Promise.resolve();
  }
  stopStream(egressId: string) {
    this.calls.push({ action: 'stopStream', roomId: egressId, userId: '' });
    return Promise.resolve();
  }
  /** Tests sign webhooks with the literal token `test`. */
  receiveWebhook(body: string, authorization: string | undefined) {
    if (authorization !== 'test') return Promise.resolve(null);
    return Promise.resolve(JSON.parse(body) as EgressUpdate);
  }
}
