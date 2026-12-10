
import Fastify from "fastify";
import websocket from "@fastify/websocket";
import cors from "@fastify/cors";
import { z } from "zod";

import {
  TelemetryStore,
  telemetrySchema,
  type Telemetry,
} from "./telemetry-store.js";

const app = Fastify({ logger: true });

await app.register(cors, {
  origin: "http://localhost:5173",
});

await app.register(websocket);

const store = new TelemetryStore();

const batchSchema = z.array(telemetrySchema).max(1000);

let pending: Telemetry[] = [];

const MAX_PENDING = 5000;

app.get("/health", async () => ({
  status: "ok",
  service: "robotrace-api",
}));

app.get("/api/devices", async () => {
  return store.getDevices();
});

app.get<{
  Params: {
    deviceId: string;
    stream: string;
  };
}>("/api/devices/:deviceId/streams/:stream", async (request) => {
  const { deviceId, stream } = request.params;

  return store.getSamples(deviceId, stream);
});

app.post("/api/telemetry", async (request, reply) => {
  const result = batchSchema.safeParse(request.body);

  if (!result.success) {
    return reply.code(400).send({
      error: "Invalid telemetry batch",
      details: result.error.issues,
    });
  }

  for (const message of result.data) {
    store.ingest(message);
    pending.push(message);
  }

  if (pending.length > MAX_PENDING) {
    pending = pending.slice(-MAX_PENDING);
  }

  return {
    accepted: result.data.length,
  };
});

app.get("/ws", { websocket: true }, (socket) => {
  socket.send(JSON.stringify({
    type: "snapshot",
    devices: store.getDevices(),
    samples: [],
  }));

  socket.on("error", (error) => {
    app.log.warn(error);
  });
});

// Broadcast at 10 Hz, not 221 individual messages per second.
const timer = setInterval(() => {
  const samples = pending;
  pending = [];

  const frame = JSON.stringify({
    type: "telemetry",
    serverTimeMs: Date.now(),
    devices: store.getDevices(),
    samples,
  });

  for (const client of app.websocketServer.clients) {
    if (
      client.readyState === 1 &&
      client.bufferedAmount < 1024 * 1024
    ) {
      client.send(frame);
    }
  }
}, 100);

app.addHook("onClose", async () => {
  clearInterval(timer);
});

await app.listen({
  host: "127.0.0.1",
  port: 3001,
});

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;

  app.log.info(`Received ${signal}, shutting down`);

  clearInterval(timer);

  for (const client of app.websocketServer.clients) {
    client.terminate();
  }

  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});