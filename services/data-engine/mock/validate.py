
import sys 
import json
from collections import defaultdict

import numpy as np

streams = defaultdict(list)

path = (
    sys.argv[1]
    if len(sys.argv) > 1
    else "data/mock-session.jsonl"
)

with open(path) as f:
    for line in f:
        message = json.loads(line)
        streams[message["stream"]].append(message)

expected_rates = {
    "heartbeat": 1,
    "status": 20,
    "imu": 200,
}

for name, messages in streams.items():
    timestamps = np.array([
        m["deviceTimeUs"] for m in messages
    ])

    sequences = np.array([
        m["sequence"] for m in messages
    ])

    intervals = np.diff(timestamps) / 1000

    if len(intervals) == 0:
        continue

    actual_hz = 1000 / np.mean(intervals)

    missing = np.maximum(
        np.diff(sequences) - 1, 0
    ).sum()

    print(f"\nStream: {name}")
    print(f"Messages: {len(messages)}")
    print(f"Expected: {expected_rates[name]} Hz")
    print(f"Actual: {actual_hz:.2f} Hz")
    print(f"Mean interval: {np.mean(intervals):.3f} ms")
    print(f"Jitter std: {np.std(intervals):.3f} ms")
    print(f"Missing sequences: {missing}")
