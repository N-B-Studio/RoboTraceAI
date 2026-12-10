import AIEngineer from "./AIEngineer";
import SignalChart from "./SignalChart";
import { useTelemetry } from "./useTelemetry";
import "./App.css";

const ACC_FIELDS: [string, string, string] =
  ["ax", "ay", "az"];

const GYRO_FIELDS: [string, string, string] =
  ["gx", "gy", "gz"];

function Metric({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export default function App() {
  const { connected, devices, imu } = useTelemetry();

  const device = devices[0];

  const heartbeat = device?.latest.heartbeat?.payload;
  const status = device?.latest.status?.payload;
  const imuStream = device?.streams.imu;

  const online = connected && device?.online;

  return (
    <main className="dashboard">
      <header>
        <div>
          <h1>RoboTrace AI</h1>
          <p>Physical Sensor Data Intelligence</p>
        </div>

        <span className={connected ? "online" : "offline"}>
          {connected ? "Backend connected" : "Disconnected"}
        </span>
      </header>
      <AIEngineer deviceId={device?.deviceId} />

      <section className="panel">
        <div className="device-header">
          <div>
            <h2>{device?.deviceId ?? "Waiting for device"}</h2>
            <p>
              XIAO ESP32-S3 · ROS 2 · Simulated sensors
            </p>
          </div>

          <strong className={online ? "online" : "offline"}>
            {online ? "ONLINE" : "OFFLINE"}
          </strong>
        </div>

        <div className="metrics">
          <Metric
            label="IMU Rate"
            value={`${imuStream?.rate.toFixed(2) ?? "--"} Hz`}
          />

          <Metric
            label="Sequence Gap"
            value={`${imuStream?.gapRate.toFixed(3) ?? "--"} %`}
          />

          <Metric
            label="Wi-Fi RSSI"
            value={`${heartbeat?.wifiRssiDbm ?? "--"} dBm`}
          />

          <Metric
            label="Free Heap"
            value={
              heartbeat
                ? `${(Number(heartbeat.freeHeapBytes) / 1024)
                    .toFixed(1)} KiB`
                : "--"
            }
          />

          <Metric
            label="Temperature (mock)"
            value={
              status
                ? `${Number(status.temperatureC).toFixed(2)} °C`
                : "--"
            }
          />

          <Metric
            label="Received IMU"
            value={`${imuStream?.received ?? 0}`}
          />
        </div>

        <p className="boot-id">
          Boot ID: {device?.bootId ?? "--"}
        </p>
      </section>

      <SignalChart
        title="Accelerometer"
        samples={imu}
        fields={ACC_FIELDS}
        unit="m/s²"
      />

      <SignalChart
        title="Gyroscope"
        samples={imu}
        fields={GYRO_FIELDS}
        unit="rad/s"
      />

      <section className="panel">
        <h3>AI Engineer</h3>
        <p>
          Live telemetry available.
          AI diagnostic tools will be integrated on Day 5.
        </p>
      </section>
    </main>
  );
}
