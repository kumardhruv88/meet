import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from '@prometheus-io/client';

/**
 * Prometheus metrics (docs/13 §6): RED for HTTP, realtime gauges, and client
 * QoE digests aggregated into histograms. One registry per app instance so
 * tests stay isolated.
 */
export class Metrics {
  readonly registry = new Registry();

  readonly httpDuration = new Histogram({
    name: 'watchalong_http_request_duration_seconds',
    help: 'HTTP request latency by route and status class.',
    labelNames: ['method', 'route', 'status'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [this.registry],
  });

  readonly wsConnections = new Gauge({
    name: 'watchalong_ws_connections',
    help: 'Open realtime WebSocket connections on this instance.',
    registers: [this.registry],
  });

  readonly wsDisconnects = new Counter({
    name: 'watchalong_ws_disconnects_total',
    help: 'Realtime WebSocket disconnects, by reason.',
    labelNames: ['reason'] as const,
    registers: [this.registry],
  });

  readonly wsMessages = new Counter({
    name: 'watchalong_ws_messages_total',
    help: 'Realtime client messages handled, by type.',
    labelNames: ['type'] as const,
    registers: [this.registry],
  });

  readonly activeRooms = new Gauge({
    name: 'watchalong_active_rooms',
    help: 'Rooms with at least one socket on this instance.',
    registers: [this.registry],
  });

  readonly gameMoves = new Counter({
    name: 'watchalong_game_moves_total',
    help: 'Game moves applied, by game and who made them.',
    labelNames: ['game', 'by'] as const,
    registers: [this.registry],
  });

  readonly liveStarts = new Counter({
    name: 'watchalong_live_starts_total',
    help: 'Go Live starts, by whether they multistream.',
    labelNames: ['multistream'] as const,
    registers: [this.registry],
  });

  // Client QoE (docs/05 §8), reported by browsers every 30 s.
  readonly qoeFreezeRate = new Histogram({
    name: 'watchalong_qoe_video_freeze_ratio',
    help: 'Share of video frames dropped or frozen in a report window.',
    labelNames: ['kind'] as const,
    buckets: [0.001, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2],
    registers: [this.registry],
  });

  readonly qoeConcealment = new Histogram({
    name: 'watchalong_qoe_audio_concealment_ratio',
    help: 'Share of audio samples concealed (lost and patched) in a report window.',
    labelNames: ['kind'] as const,
    buckets: [0.001, 0.005, 0.01, 0.02, 0.05, 0.1],
    registers: [this.registry],
  });

  readonly qoeRtt = new Histogram({
    name: 'watchalong_qoe_rtt_seconds',
    help: 'Round-trip time to the SFU.',
    buckets: [0.02, 0.05, 0.1, 0.15, 0.25, 0.4, 0.6, 1],
    registers: [this.registry],
  });

  readonly qoeSyncDrift = new Histogram({
    name: 'watchalong_qoe_sync_drift_seconds',
    help: 'Absolute playback drift from the room clock in Sync Mode.',
    buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2],
    registers: [this.registry],
  });

  constructor(options: { defaults?: boolean } = {}) {
    if (options.defaults !== false)
      collectDefaultMetrics({ register: this.registry, prefix: 'watchalong_' });
  }

  async render(): Promise<{ contentType: string; body: string }> {
    return { contentType: this.registry.contentType, body: await this.registry.metrics() };
  }
}

/** `200` → `2xx`, so label cardinality stays tiny. */
export const statusClass = (status: number): string => `${String(Math.floor(status / 100))}xx`;
