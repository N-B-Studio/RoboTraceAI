
import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { z } from "zod";

import { runAgent } from "./agent/agent.js";
import {
  TelemetryStore,
  type Telemetry,
} from "./telemetry-store.js";
// ============================================================
// Application
// ============================================================

const app = Fastify({
  logger: true,
  bodyLimit: 5 * 1024 * 1024,
});

const store = new TelemetryStore();

let pending: Telemetry[] = [];
const MAX_PENDING = 5000;

await app.register(cors, {
  origin: [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ],
});

await app.register(websocket);

// ============================================================
// Configuration
// ============================================================

const HOST = "127.0.0.1";
const PORT = 3001;

const BROADCAST_INTERVAL_MS = 100;

let agentBusy = false;
let shuttingDown = false;

// ============================================================
// Environment Diagnostics
// ============================================================

app.log.info(
  {
    apiKeyLoaded: Boolean(process.env.OPENAI_API_KEY),
    model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
  },
  "AI configuration"
);

if (!process.env.OPENAI_API_KEY) {
  app.log.warn(
    "OPENAI_API_KEY is missing. Telemetry will work, but AI diagnostics will be unavailable."
  );
}

// ============================================================
// Telemetry Schema
// ============================================================

const telemetrySchema = z.object({
  schemaVersion: z.literal(1),

  deviceId: z.string().min(1),
  bootId: z.string().min(1),

  stream: z.enum([
    "heartbeat",
    "status",
    "imu",
  ]),

  sequence: z.number().int().nonnegative(),

  deviceTimeUs: z.number().nonnegative(),

  hostTimeMs: z.number().optional(),

  simulated: z.boolean(),

  payload: z.record(z.string(), z.unknown()),
});

const telemetryBatchSchema = z.object({
  samples: z.array(telemetrySchema).min(1).max(5000),
});

// ============================================================
// Health Endpoint
// ============================================================

app.get("/health", async () => {
  return {
    status: "ok",
    service: "robotrace-api",
    aiConfigured: Boolean(process.env.OPENAI_API_KEY),
    agentBusy,
  };
});

// ============================================================
// Telemetry Ingestion
// ============================================================

app.post("/api/telemetry", async (request, reply) => {
  // Support both a raw array and { samples: [...] }.
  const body = Array.isArray(request.body)
    ? { samples: request.body }
    : request.body;

  const parsed = telemetryBatchSchema.safeParse(body);

  if (!parsed.success) {
    return reply.code(400).send({
      error: "Invalid telemetry batch",
      detail: parsed.error.issues,
    });
  }

  for (const sample of parsed.data.samples) {
    store.ingest(sample);
    pending.push(sample);
  }

  if (pending.length > MAX_PENDING) {
    pending = pending.slice(-MAX_PENDING);
  }

  return {
    accepted: parsed.data.samples.length,
  };
});

// ============================================================
// Device Registry API
// ============================================================

app.get("/api/devices", async () => {
  return store.getDevices();
});

app.get<{
  Params: {
    deviceId: string;
  };
}>(
  "/api/devices/:deviceId",
  async (request, reply) => {
    const device = store.getDevices().find(
      (item) =>
        item.deviceId === request.params.deviceId
    );

    if (!device) {
      return reply.code(404).send({
        error: "Device not found",
      });
    }

    return device;
  }
);

// ============================================================
// Historical Ring Buffer API
// ============================================================

app.get<{
  Params: {
    deviceId: string;
    stream: string;
  };
}>(
  "/api/devices/:deviceId/streams/:stream",
  async (request, reply) => {
    const { deviceId, stream } = request.params;

    const parsedStream = z.enum([
      "heartbeat",
      "status",
      "imu",
    ]).safeParse(stream);

    if (!parsedStream.success) {
      return reply.code(400).send({
        error: "Invalid stream",
      });
    }

    return store.getSamples(
      deviceId,
      parsedStream.data
    );
  }
);

// ============================================================
// WebSocket
// ============================================================

function createSnapshot() {
  return {
    type: "snapshot",
    timestamp: Date.now(),
    devices: store.getDevices(),
  };
}

app.get(
  "/ws",
  { websocket: true },
  (socket) => {
    app.log.info("WebSocket client connected");

    socket.send(
      JSON.stringify(createSnapshot())
    );

    socket.on("close", () => {
      app.log.info("WebSocket client disconnected");
    });

    socket.on("error", (error) => {
      app.log.error(
        { err: error },
        "WebSocket error"
      );
    });
  }
);

// ============================================================
// WebSocket Broadcast
// ============================================================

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
    if (client.readyState !== 1) {
      continue;
    }

    if (client.bufferedAmount > 1024 * 1024) {
      continue;
    }

    client.send(frame);
  }
}, BROADCAST_INTERVAL_MS);
// ============================================================
// AI Diagnostic API
// ============================================================

const chatSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  deviceId: z.string().optional(),
});

app.post("/api/ai/chat", async (request, reply) => {
  const parsed = chatSchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.code(400).send({
      error: "Invalid chat request",
      detail: parsed.error.issues,
    });
  }

  if (!process.env.OPENAI_API_KEY) {
    return reply.code(503).send({
      error: "AI configuration missing",
      detail: "OPENAI_API_KEY is not loaded",
    });
  }

  if (agentBusy) {
    return reply.code(429).send({
      error: "Agent is busy",
    });
  }

  agentBusy = true;

  const started = performance.now();

  app.log.info(
    {
      deviceId: parsed.data.deviceId,
      question: parsed.data.question,
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
    },
    "AI diagnostic request started"
  );

  try {
    const result = await runAgent(
      store,
      parsed.data.question,
      parsed.data.deviceId
    );

    const durationMs = Math.round(
      performance.now() - started
    );

    app.log.info(
      {
        durationMs,
        totalTokens: result.totalTokens,
        rounds: result.rounds,
        toolCalls: result.trace.length,
      },
      "AI diagnostic request completed"
    );

    return {
      ...result,
      durationMs,
    };

  } catch (error) {
    const err = error as {
      name?: string;
      message?: string;
      status?: number;
      code?: string;
      stack?: string;
    };

    // Redact the configured API key from error messages.
    const apiKey = process.env.OPENAI_API_KEY;

    let detail = err.message ?? String(error);

    if (apiKey) {
      detail = detail.replaceAll(apiKey, "[REDACTED]");
    }

    app.log.error(
      {
        name: err.name,
        status: err.status,
        code: err.code,
        detail,
      },
      "AI diagnostic request failed"
    );

    return reply.code(500).send({
      error: "AI diagnostic request failed",

      // Local development diagnostics only.
      detail,

      errorType: err.name ?? "UnknownError",
      upstreamStatus: err.status ?? null,
      upstreamCode: err.code ?? null,
    });

  } finally {
    agentBusy = false;
  }
});

// ============================================================
// Graceful Shutdown
// ============================================================

async function shutdown(signal: string) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  app.log.info(
    `Received ${signal}, shutting down`
  );

  clearInterval(timer);

  for (const client of app.websocketServer.clients) {
    client.terminate();
  }

  const forceExit = setTimeout(() => {
    app.log.error("Shutdown timeout");
    process.exit(1);
  }, 5000);

  forceExit.unref();

  try {
    await app.close();

    clearTimeout(forceExit);

    app.log.info("Server closed successfully");

    process.exit(0);

  } catch (error) {
    clearTimeout(forceExit);

    app.log.error(
      { err: error },
      "Shutdown failed"
    );

    process.exit(1);
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});

// ============================================================
// Start Server
// ============================================================

try {
  await app.listen({
    host: HOST,
    port: PORT,
  });

  app.log.info("====================================");
  app.log.info("RoboTrace AI Backend Ready");
  app.log.info(`HTTP: http://${HOST}:${PORT}`);
  app.log.info(`WebSocket: ws://${HOST}:${PORT}/ws`);
  app.log.info(`AI: http://${HOST}:${PORT}/api/ai/chat`);
  app.log.info("====================================");

} catch (error) {
  clearInterval(timer);

  app.log.error(
    { err: error },
    "Server startup failed"
  );

  process.exit(1);
}
