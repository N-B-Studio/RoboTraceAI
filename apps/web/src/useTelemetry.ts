
import { useEffect, useState } from "react";

export interface Telemetry {
  deviceId: string;
  bootId: string;
  stream: string;
  sequence: number;
  deviceTimeUs: number;
  hostTimeMs?: number;
  simulated?: boolean;
  payload: Record<string, number | string | boolean>;
}

export interface Device {
  deviceId: string;
  bootId: string;
  online: boolean;

  latest: Record<string, Telemetry>;

  streams: Record<string, {
    rate: number;
    gapRate: number;
    received: number;
    missing: number;
  }>;
}

const MAX_IMU_SAMPLES = 2000;

export function useTelemetry() {
  const [connected, setConnected] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]);
  const [imu, setImu] = useState<Telemetry[]>([]);

  useEffect(() => {
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let stopped = false;

    function connect() {
      socket = new WebSocket("ws://localhost:3001/ws");

      socket.onopen = () => {
        setConnected(true);
        setImu([]);
      };

      socket.onmessage = (event) => {
        const frame = JSON.parse(event.data);

        const nextDevices: Device[] = frame.devices ?? [];

        setDevices(nextDevices);

        const device = nextDevices[0];

        if (!device) return;

        const samples: Telemetry[] = (
          frame.samples ?? []
        ).filter(
          (sample: Telemetry) =>
            sample.stream === "imu" &&
            sample.deviceId === device.deviceId &&
            sample.bootId === device.bootId
        );

        setImu((previous) => {
          const sameBoot = previous.filter(
            (sample) =>
              sample.deviceId === device.deviceId &&
              sample.bootId === device.bootId
          );

          return [...sameBoot, ...samples]
            .slice(-MAX_IMU_SAMPLES);
        });
      };

      socket.onclose = () => {
        setConnected(false);

        if (!stopped) {
          retry = setTimeout(connect, 2000);
        }
      };

      socket.onerror = () => {
        socket?.close();
      };
    }

    connect();

    return () => {
      stopped = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, []);

  return {
    connected,
    devices,
    imu,
  };
}
