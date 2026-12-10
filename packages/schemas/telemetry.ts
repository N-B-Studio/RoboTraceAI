export interface TelemetryEnvelope<
  TStream extends string,
  TPayload
> {
  schemaVersion: 1;

  deviceId: string;
  bootId: string;

  stream: TStream;
  sequence: number;

  deviceTimeUs: number;
  hostTimeMs?: number;

  simulated: boolean;

  payload: TPayload;
}

export interface HeartbeatPayload {
  uptimeMs: number;
  firmwareVersion: string;
  freeHeapBytes: number;
  wifiRssiDbm: number;
}

export interface StatusPayload {
  targetPositionDeg: number;
  actualPositionDeg: number;
  temperatureC: number;
  voltageV: number;
}

export interface ImuPayload {
  ax: number;
  ay: number;
  az: number;

  gx: number;
  gy: number;
  gz: number;
}

export type HeartbeatMessage =
  TelemetryEnvelope<
    "heartbeat",
    HeartbeatPayload
  >;

export type StatusMessage =
  TelemetryEnvelope<
    "status",
    StatusPayload
  >;

export type ImuMessage =
  TelemetryEnvelope<
    "imu",
    ImuPayload
  >;

export type TelemetryMessage =
  | HeartbeatMessage
  | StatusMessage
  | ImuMessage;