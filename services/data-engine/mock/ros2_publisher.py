
import json
import time
import uuid

import rclpy
from rclpy.node import Node
from rclpy.qos import (
    QoSProfile,
    ReliabilityPolicy,
    HistoryPolicy,
)
from std_msgs.msg import String

from generator import heartbeat, status, imu


class MockRobotPublisher(Node):

    def __init__(self):
        super().__init__("robotrace_mock_robot")

        self.device_id = "esp32-mock-001"
        self.boot_id = str(uuid.uuid4())
        self.start_ns = time.monotonic_ns()

        self.sequences = {
            "heartbeat": 0,
            "status": 0,
            "imu": 0,
        }

        reliable_qos = QoSProfile(
            history=HistoryPolicy.KEEP_LAST,
            depth=10,
            reliability=ReliabilityPolicy.RELIABLE,
        )

        sensor_qos = QoSProfile(
            history=HistoryPolicy.KEEP_LAST,
            depth=50,
            reliability=ReliabilityPolicy.BEST_EFFORT,
        )

        self.publishers_map = {
            "heartbeat": self.create_publisher(
                String,
                "/robotrace/heartbeat",
                reliable_qos,
            ),
            "status": self.create_publisher(
                String,
                "/robotrace/status",
                sensor_qos,
            ),
            "imu": self.create_publisher(
                String,
                "/robotrace/imu",
                sensor_qos,
            ),
        }

        self.create_timer(
            1.0,
            lambda: self.publish_stream(
                "heartbeat", heartbeat
            ),
        )

        self.create_timer(
            0.05,
            lambda: self.publish_stream(
                "status", status
            ),
        )

        self.create_timer(
            0.005,
            lambda: self.publish_stream(
                "imu", imu
            ),
        )

        self.get_logger().info(
            "RoboTrace Mock Robot started"
        )

    def publish_stream(self, stream, factory):
        timestamp_us = (
            time.monotonic_ns() - self.start_ns
        ) // 1000

        sequence = self.sequences[stream]

        envelope = {
            "schemaVersion": 1,
            "deviceId": self.device_id,
            "bootId": self.boot_id,
            "stream": stream,
            "sequence": sequence,
            "deviceTimeUs": timestamp_us,
            "simulated": True,
            "payload": factory(
                timestamp_us / 1_000_000
            ),
        }

        msg = String()
        msg.data = json.dumps(
            envelope,
            separators=(",", ":"),
        )

        self.publishers_map[stream].publish(msg)

        self.sequences[stream] += 1


def main():
    rclpy.init()
    node = MockRobotPublisher()

    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()

        if rclpy.ok():
            rclpy.shutdown()


if __name__ == "__main__":
    main()
