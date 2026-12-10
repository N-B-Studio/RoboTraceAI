
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import type OpenAI from "openai";
import type { TelemetryStore } from "../telemetry-store.js";

const analyzerPath = fileURLToPath(
  new URL(
    "../../../../services/data-engine/analyzers/imu_analyzer.py",
    import.meta.url
  )
);

const pythonPath = fileURLToPath(
  new URL(
    "../../../../services/data-engine/.venv/bin/python",
    import.meta.url
  )
);

export const toolDefinitions:
  OpenAI.Chat.Completions.ChatCompletionTool[] = [
    {
      type: "function",
      function: {
        name: "list_devices",
        description:
          "List available physical devices and their online state.",
        parameters: {
          type: "object",
          properties: {},
          required: [],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_device_status",
        description:
          "Get device health, heartbeat, RSSI, heap and stream statistics.",
        parameters: {
          type: "object",
          properties: {
            deviceId: { type: "string" },
          },
          required: ["deviceId"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "analyze_imu",
        description:
          "Analyze recent IMU data using deterministic statistics, tilt estimation and frequency analysis. Returns structured evidence.",
        parameters: {
          type: "object",
          properties: {
            deviceId: { type: "string" },
            windowSeconds: {
              type: "number",
              minimum: 1,
              maximum: 20,
            },
          },
          required: ["deviceId", "windowSeconds"],
          additionalProperties: false,
        },
      },
    },
  ];

function runPython(samples: unknown[]): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      pythonPath,
      [analyzerPath],
      { stdio: ["pipe", "pipe", "pipe"] }
    );

    let stdout = "";
    let stderr = "";

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Analyzer timeout"));
    }, 5000);

    child.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    child.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.stdin.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.on("close", (code) => {
      clearTimeout(timer);

      if (code !== 0) {
        reject(new Error(stderr || stdout));
        return;
      }

      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error("Invalid analyzer output"));
      }
    });

    child.stdin.end(JSON.stringify(samples));
  });
}

const deviceArgs = z.object({
  deviceId: z.string().min(1),
}).strict();

const imuArgs = deviceArgs.extend({
  windowSeconds: z.number().min(1).max(20),
});

export async function executeTool(
  store: TelemetryStore,
  name: string,
  rawArgs: unknown
): Promise<unknown> {
  switch (name) {
    case "list_devices": {
      z.object({}).strict().parse(rawArgs);

      return store.getDevices().map((device) => ({
        deviceId: device.deviceId,
        bootId: device.bootId,
        online: device.online,
      }));
    }

    case "get_device_status": {
      const { deviceId } = deviceArgs.parse(rawArgs);

      return store.getDevices().find(
        (device) => device.deviceId === deviceId
      ) ?? { error: "Device not found" };
    }

    case "analyze_imu": {
      const args = imuArgs.parse(rawArgs);

      const device = store.getDevices().find(
        (d) => d.deviceId === args.deviceId
      );

      if (!device) {
        return { error: "Device not found" };
      }

      if (!device.online) {
        return { error: "Device is offline" };
      }

      const all = store.getSamples(
        args.deviceId,
        "imu"
      );

      const latest = all.at(-1);

      if (!latest) {
        return { error: "No IMU data available" };
      }

      const cutoff =
        latest.deviceTimeUs -
        args.windowSeconds * 1e6;

      const samples = all.filter(
        (sample) =>
          sample.bootId === device.bootId &&
          sample.deviceTimeUs >= cutoff
      );

      const hostAgeMs =
        latest.hostTimeMs === undefined
          ? null
          : Date.now() - latest.hostTimeMs;

      if (hostAgeMs !== null && hostAgeMs > 2000) {
        return { error: "IMU data is stale", hostAgeMs };
      }

      const result = await runPython(samples);

      return {
        requestedWindowSeconds: args.windowSeconds,
        hostAgeMs,
        evidence: result,
      };
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}
