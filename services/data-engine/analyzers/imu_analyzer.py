
import json
import sys

import numpy as np
from scipy.signal import detrend, periodogram


GRAVITY = 9.81


def analyze(samples):
    if len(samples) < 100:
        return {
            "error": "Insufficient IMU samples",
            "sampleCount": len(samples),
        }

    identities = {
        (s["deviceId"], s["bootId"], s["stream"])
        for s in samples
    }

    if len(identities) != 1:
        return {"error": "Mixed device or boot sessions"}

    t = np.array([
        s["deviceTimeUs"] / 1e6 for s in samples
    ])

    t = t - t[0]

    acc = np.array([
        [s["payload"][k] for k in ("ax", "ay", "az")]
        for s in samples
    ], dtype=float)

    gyro = np.array([
        [s["payload"][k] for k in ("gx", "gy", "gz")]
        for s in samples
    ], dtype=float)

    if not (
        np.isfinite(acc).all()
        and np.isfinite(gyro).all()
        and np.all(np.diff(t) > 0)
    ):
        return {"error": "Invalid values or timestamps"}

    duration = float(t[-1])
    sample_rate = (len(t) - 1) / duration

    intervals = np.diff(t)

    sequences = np.array([
        s["sequence"] for s in samples
    ])

    seq_delta = np.diff(sequences)

    if np.any(seq_delta <= 0):
        return {"error": "Duplicate or reordered samples"}

    missing = int(
        np.maximum(seq_delta - 1, 0).sum()
    )

    gap_rate = missing / (len(samples) + missing)

    acc_mean = acc.mean(axis=0)
    acc_std = acc.std(axis=0)

    acc_norm = np.linalg.norm(acc, axis=1)
    gyro_norm = np.linalg.norm(gyro, axis=1)

    dynamic_acc = acc - acc_mean

    vibration_rms = float(
        np.sqrt(np.mean(np.sum(dynamic_acc ** 2, axis=1)))
    )

    gyro_rms = float(
        np.sqrt(np.mean(gyro_norm ** 2))
    )

    tilt = float(np.degrees(np.arctan2(
        np.linalg.norm(acc_mean[:2]),
        acc_mean[2],
    )))

    peak_acc = float(acc_norm.max())
    peak_index = int(np.argmax(acc_norm))

    stationary = (
        vibration_rms < 0.15
        and gyro_rms < 0.03
        and abs(float(acc_norm.mean()) - GRAVITY) < 0.3
    )

    # Resample before frequency-domain analysis.
    # Interpolation is permitted only for small gaps.
    spectrum = None

    fft_eligible = (
        duration >= 2
        and 180 <= sample_rate <= 220
        and gap_rate < 0.01
        and intervals.max() < 0.025
    )

    if fft_eligible:
        fs = 200.0

        uniform_t = np.arange(0, duration, 1 / fs)

        uniform_acc = np.column_stack([
            np.interp(uniform_t, t, acc[:, axis])
            for axis in range(3)
        ])

        signal = detrend(
            uniform_acc,
            axis=0,
            type="constant",
        )

        frequencies, power = periodogram(
            signal,
            fs=fs,
            window="hann",
            axis=0,
            scaling="density",
        )

        total_power = power.sum(axis=1)

        mask = (
            (frequencies >= 2)
            & (frequencies <= 80)
        )

        candidates = np.flatnonzero(mask)

        peak_bin = candidates[
            np.argmax(total_power[candidates])
        ]

        band_power = float(total_power[mask].sum())

        peak_fraction = (
            float(total_power[peak_bin] / band_power)
            if band_power > 0 else 0.0
        )

        spectrum = {
            "dominantFrequencyHz": float(
                frequencies[peak_bin]
            ),
            "peakPowerFraction": peak_fraction,
            "frequencyResolutionHz": (
                fs / len(uniform_t)
            ),
            "resampledRateHz": fs,
        }

    events = []

    if stationary:
        events.append("stationary_signal")

        if tilt > 10:
            events.append("sustained_tilt")

    if peak_acc > 15:
        events.append("high_acceleration_transient_candidate")

    if (
        vibration_rms > 0.3
        and spectrum is not None
        and spectrum["peakPowerFraction"] > 0.15
    ):
        events.append("periodic_vibration_candidate")

    return {
        "deviceId": samples[0]["deviceId"],
        "bootId": samples[0]["bootId"],
        "simulated": any(
            s.get("simulated", False)
            for s in samples
        ),
        "window": {
            "startDeviceTimeUs": samples[0]["deviceTimeUs"],
            "endDeviceTimeUs": samples[-1]["deviceTimeUs"],
            "durationSeconds": duration,
            "sampleCount": len(samples),
        },
        "quality": {
            "sampleRateHz": sample_rate,
            "missingSequences": missing,
            "sequenceGapPercent": gap_rate * 100,
            "timingJitterMs": float(
                intervals.std() * 1000
            ),
            "maxIntervalMs": float(
                intervals.max() * 1000
            ),
            "fftEligible": bool(fft_eligible),
        },
        "accelerometer": {
            "mean": acc_mean.tolist(),
            "std": acc_std.tolist(),
            "meanMagnitude": float(acc_norm.mean()),
            "peakMagnitude": peak_acc,
            "peakDeviceTimeUs": samples[
                peak_index
            ]["deviceTimeUs"],
            "dynamicRms": vibration_rms,
            "unit": "m/s^2",
        },
        "gyroscope": {
            "mean": gyro.mean(axis=0).tolist(),
            "rmsMagnitude": gyro_rms,
            "unit": "rad/s",
        },
        "motion": {
            "stationaryCandidate": bool(stationary),
            "estimatedTiltDeg": tilt,
            "tiltEstimateReliable": bool(stationary),
        },
        "frequency": spectrum,
        "eventCandidates": events,
    }


if __name__ == "__main__":
    try:
        samples = json.load(sys.stdin)
        result = analyze(samples)

        print(json.dumps(
            result,
            allow_nan=False,
        ))

    except Exception as error:
        print(json.dumps({
            "error": str(error)
        }))
        sys.exit(1)
