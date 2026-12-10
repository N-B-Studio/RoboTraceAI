
import { z } from "zod";

export const telemetrySchema = z.object({
  schemaVersion: z.literal(1),
  deviceId: z.string().min(1),
  bootId: z.string().min(1),
  stream: z.enum(["heartbeat", "status", "imu"]),
  sequence: z.number().int().nonnegative(),
  deviceTimeUs: z.number().int().nonnegative(),
  hostTimeMs: z.number().optional(),
  simulated: z.boolean().optional(),
  payload: z.record(z.string(), z.unknown()),
});

export type Telemetry = z.infer<typeof telemetrySchema>;

const MAX_SAMPLES = 4000;

class RingBuffer<T> {
  private items: Array<T | undefined>;
  private cursor = 0;
  private count = 0;

  constructor(private capacity: number) {
    this.items = new Array(capacity);
  }

  push(item: T) {
    this.items[this.cursor] = item;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
  }

  values(): T[] {
    const start =
      (this.cursor - this.count + this.capacity) % this.capacity;

    return Array.from(
      { length: this.count },
      (_, i) => this.items[(start + i) % this.capacity] as T
    );
  }
}

interface StreamState {
  lastSequence: number;
  received: number;
  missing: number;
  duplicates: number;
  reordered: number;
  firstDeviceTimeUs: number;
  lastDeviceTimeUs: number;
}

interface DeviceState {
  deviceId: string;
  bootId: string;
  lastSeenMs: number;
  lastHeartbeatMs: number | null;
  streams: Map<string, StreamState>;
  latest: Record<string, Telemetry>;
  buffers: Map<string, RingBuffer<Telemetry>>;
}

export class TelemetryStore {
  private devices = new Map<string, DeviceState>();

  ingest(message: Telemetry) {
    let device = this.devices.get(message.deviceId);

    // A new boot starts a new runtime session.
    if (!device || device.bootId !== message.bootId) {
      device = {
        deviceId: message.deviceId,
        bootId: message.bootId,
        lastSeenMs: Date.now(),
        lastHeartbeatMs: null,
        streams: new Map(),
        latest: {},
        buffers: new Map(),
      };

      this.devices.set(message.deviceId, device);
    }

    let stream = device.streams.get(message.stream);

    if (!stream) {
      stream = {
        lastSequence: message.sequence,
        received: 0,
        missing: 0,
        duplicates: 0,
        reordered: 0,
        firstDeviceTimeUs: message.deviceTimeUs,
        lastDeviceTimeUs: message.deviceTimeUs,
      };

      device.streams.set(message.stream, stream);
    }

    device.lastSeenMs = Date.now();

    if (stream.received > 0) {
      const delta = message.sequence - stream.lastSequence;

      if (delta === 0) {
        stream.duplicates++;
        return;
      }

      if (delta < 0) {
        stream.reordered++;
        return;
      }

      if (delta > 1) {
        stream.missing += delta - 1;
      }
    }

    stream.lastSequence = message.sequence;
    stream.lastDeviceTimeUs = message.deviceTimeUs;
    stream.received++;

    if (message.stream === "heartbeat") {
      device.lastHeartbeatMs = Date.now();
    }

    device.latest[message.stream] = message;

    let buffer = device.buffers.get(message.stream);

    if (!buffer) {
      buffer = new RingBuffer<Telemetry>(MAX_SAMPLES);
      device.buffers.set(message.stream, buffer);
    }

    buffer.push(message);
  }

  getDevices() {
    return Array.from(this.devices.values()).map((device) => ({
      deviceId: device.deviceId,
      bootId: device.bootId,

      online:
        device.lastHeartbeatMs !== null &&
        Date.now() - device.lastHeartbeatMs < 3500,

      lastSeenMs: device.lastSeenMs,

      latest: device.latest,

      streams: Object.fromEntries(
        Array.from(device.streams.entries()).map(([name, stream]) => {
          const duration =
            (stream.lastDeviceTimeUs - stream.firstDeviceTimeUs) / 1e6;

          const rate =
            duration > 0 ? (stream.received - 1) / duration : 0;

          const total = stream.received + stream.missing;

          return [
            name,
            {
              ...stream,
              rate,
              gapRate: total > 0
                ? (stream.missing / total) * 100
                : 0,
            },
          ];
        })
      ),
    }));
  }

  getSamples(deviceId: string, stream: string) {
    return this.devices
      .get(deviceId)
      ?.buffers.get(stream)
      ?.values() ?? [];
  }
}
