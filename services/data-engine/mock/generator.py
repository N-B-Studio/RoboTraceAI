
import asyncio
import json
import math
import random
import time
import uuid

DEVICE_ID = "esp32-mock-001"
BOOT_ID = str(uuid.uuid4())
START_NS = time.monotonic_ns()


def device_time_us():
    return (time.monotonic_ns() - START_NS) // 1000


def heartbeat(t):
    return {
        "uptimeMs": int(t * 1000),
        "firmwareVersion": "0.1.0",
        "freeHeapBytes": 182400,
        "wifiRssiDbm": -62,
    }


def status(t):
    return {
        "targetPositionDeg": 0.0,
        "actualPositionDeg": 0.0,
        "temperatureC": 30.0,
        "voltageV": 5.0,
    }


def imu(t):
    return {
        "ax": random.gauss(0, 0.02),
        "ay": random.gauss(0, 0.02),
        "az": 9.81 + random.gauss(0, 0.02),
        "gx": random.gauss(0, 0.001),
        "gy": random.gauss(0, 0.001),
        "gz": random.gauss(0, 0.001),
    }


async def publish_stream(stream, hz, factory):
    sequence = 0
    period = 1.0 / hz

    loop = asyncio.get_running_loop()
    deadline = loop.time()

    while True:
        timestamp_us = device_time_us()
        t = timestamp_us / 1_000_000

        message = {
            "schemaVersion": 1,
            "deviceId": DEVICE_ID,
            "bootId": BOOT_ID,
            "stream": stream,
            "sequence": sequence,
            "deviceTimeUs": timestamp_us,
            "simulated": True,
            "payload": factory(t),
        }

        print(json.dumps(message, separators=(",", ":")))

        sequence += 1
        deadline += period

        now = loop.time()

        if now > deadline:
            missed = math.floor(
                (now - deadline) / period
            ) + 1

            sequence += missed
            deadline += missed * period

        await asyncio.sleep(
            max(0, deadline - loop.time())
        )


async def main():
    await asyncio.gather(
        publish_stream("heartbeat", 1, heartbeat),
        publish_stream("status", 20, status),
        publish_stream("imu", 200, imu),
    )


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
