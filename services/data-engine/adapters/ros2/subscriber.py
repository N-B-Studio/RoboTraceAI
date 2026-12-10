from pathlib import Path
import sys

DATA_ENGINE_ROOT = Path(__file__).resolve().parents[2]

sys.path.insert(0, str(DATA_ENGINE_ROOT))

from ingestion.forwarder import TelemetryForwarder

import json
import time
from pathlib import Path
from collections import defaultdict

import rclpy
from rclpy.node import Node
from rclpy.qos import (
    QoSProfile,
    ReliabilityPolicy,
    HistoryPolicy,
)
from std_msgs.msg import String


class RoboTraceSubscriber(Node):

    def __init__(self):
        super().__init__("robotrace_collector")
        self.forwarder = TelemetryForwarder()

        self.streams = [
            "heartbeat",
            "status",
            "imu",
        ]

        self.counts = defaultdict(int)
        self.total_counts = defaultdict(int)
        self.missing = defaultdict(int)
        self.last_sequences = {}
        self.invalid_messages = 0

        self.last_report_ns = time.monotonic_ns()

        output_dir = Path("data")
        output_dir.mkdir(exist_ok=True)

        self.output = open(
            output_dir / "ros2-session.jsonl",
            "w",
            encoding="utf-8",
        )

        qos = QoSProfile(
            history=HistoryPolicy.KEEP_LAST,
            depth=100,
            reliability=ReliabilityPolicy.BEST_EFFORT,
        )

        for stream in self.streams:
            self.create_subscription(
                String,
                f"/robotrace/{stream}",
                lambda msg, s=stream: self.on_message(
                    msg, s
                ),
                qos,
            )

        self.create_timer(1.0, self.report)

        self.get_logger().info(
            "RoboTrace Collector started"
        )

    def on_message(self, msg, expected_stream):
        receive_time_ms = time.time_ns() // 1_000_000

        try:
            data = json.loads(msg.data)

            if data["schemaVersion"] != 1:
                raise ValueError("Unsupported schema")

            stream = data["stream"]

            if stream != expected_stream:
                raise ValueError("Stream mismatch")

            sequence = data["sequence"]

            key = (
                data["deviceId"],
                data["bootId"],
                stream,
            )

        except (
            json.JSONDecodeError,
            KeyError,
            TypeError,
            ValueError,
        ):
            self.invalid_messages += 1
            return

        data["hostTimeMs"] = receive_time_ms

        previous = self.last_sequences.get(key)

        if previous is not None:
            gap = sequence - previous - 1

            if gap > 0:
                self.missing[stream] += gap

        if previous is None or sequence > previous:
            self.last_sequences[key] = sequence

        self.counts[stream] += 1
        self.total_counts[stream] += 1

        self.output.write(
            json.dumps(
                data,
                separators=(",", ":"),
            ) + "\n"
        )
        self.forwarder.submit(data)

    def report(self):
        now = time.monotonic_ns()

        elapsed = (
            now - self.last_report_ns
        ) / 1_000_000_000

        parts = []

        for stream in self.streams:
            hz = self.counts[stream] / elapsed

            parts.append(
                f"{stream}={hz:.1f}Hz "
                f"gap={self.missing[stream]}"
            )

            self.counts[stream] = 0

        self.output.flush()

        self.get_logger().info(
            " | ".join(parts)
            + f" | invalid={self.invalid_messages}"
        )

        self.last_report_ns = now

    def close(self):
        self.output.flush()
        self.output.close()
        self.forwarder.close()


def main():
    rclpy.init()
    node = RoboTraceSubscriber()

    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.close()
        node.destroy_node()

        if rclpy.ok():
            rclpy.shutdown()


if __name__ == "__main__":
    main()
