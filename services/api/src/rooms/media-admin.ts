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
}

export interface MediaAction {
  action: 'mute' | 'muteAll' | 'remove';
  roomId: string;
  userId: string;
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
}
