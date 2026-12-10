
import json
import sys
from collections import defaultdict

import numpy as np

path = (
    sys.argv[1]
    if len(sys.argv) > 1
    else "data/mock-session.jsonl"
)

expected_rates = {
    "heartbeat": 1,
    "status": 20,
    "imu": 200,
}

streams = defaultdict(list)

with open(path, encoding="utf-8") as f:
    for line in f:
        message = json.loads(line)

        key = (
            message["deviceId"],
            message["bootId"],
            message["stream"],
        )

        streams[key].append(message)

print(f"Dataset: {path}")

for (device, boot, name), messages in streams.items():

    timestamps = np.array([
        m["deviceTimeUs"] for m in messages
    ], dtype=np.int64)

    sequences = np.array([
        m["sequence"] for m in messages
    ], dtype=np.int64)

    intervals = np.diff(timestamps) / 1000

    if len(intervals) == 0:
        continue

    sequence_diff = np.diff(sequences)

    missing = np.maximum(
        sequence_diff - 1, 0
    ).sum()

    duplicates = np.sum(sequence_diff == 0)
    reordered = np.sum(sequence_diff < 0)

    actual_hz = (
        1000 / np.mean(intervals)
        if np.mean(intervals) > 0
        else float("nan")
    )

    expected_hz = expected_rates.get(name, 0)

    gap_rate = (
        missing / (len(messages) + missing) * 100
    )

    print(f"\nDevice: {device}")
    print(f"Boot: {boot}")
    print(f"Stream: {name}")
    print(f"Messages: {len(messages)}")
    print(f"Expected: {expected_hz} Hz")
    print(f"Actual: {actual_hz:.2f} Hz")
    print(f"Mean interval: {np.mean(intervals):.3f} ms")
    print(f"Jitter std: {np.std(intervals):.3f} ms")
    print(f"Missing sequences: {missing}")
    print(f"Sequence gap rate: {gap_rate:.3f}%")
    print(f"Adjacent duplicates: {duplicates}")
    print(f"Reordered transitions: {reordered}")
