# RoboTrace AI — Local runtime runbook

## Prerequisites
Ubuntu 24.04, ROS 2 Jazzy, Docker, Node.js, npm dependencies installed, Python 3.12 venv at `services/data-engine/.venv`, PlatformIO, flashed ESP32-S3, and `apps/api/.env` with working model credentials. Never commit secrets. Install tmux with `sudo apt install tmux`.

## One-command startup
Place `run.sh` in the repository root. Stop existing manually launched processes first.

```bash
cd ~/x/RoboTraceAI
chmod +x run.sh
./run.sh start
```

Optional explicit serial port: `ESP32_PORT=/dev/ttyACM1 ./run.sh start`.
Open http://localhost:5173 (or the URL printed by Vite).
Use Ctrl-b then n/p to switch windows, Ctrl-b then d to detach.
`./run.sh attach`, `./run.sh status`, `./run.sh stop`.
Stopping host services does not power off ESP32. If it does not reconnect after Agent restart, reset it.

## Manual startup (five terminals)

### T1 — Agent
```bash
docker start robotrace-microros-agent
docker logs -f robotrace-microros-agent
```
If container does not exist, create it once:
```bash
docker run -d --name robotrace-microros-agent --network host --ipc host -e ROS_DOMAIN_ID=0 microros/micro-ros-agent:jazzy udp4 --port 8888 -v4
```

### T2 — API (start before collector)
```bash
cd ~/x/RoboTraceAI/apps/api
npm run dev
```

### T3 — Collector
```bash
cd ~/x/RoboTraceAI
source setup-env.sh
export ROS_AUTOMATIC_DISCOVERY_RANGE=SUBNET
python services/data-engine/adapters/ros2/subscriber.py
```
Archive `data/ros2-session.jsonl` before restarting the collector if it still uses overwrite mode.

### T4 — Web
```bash
cd ~/x/RoboTraceAI/apps/web
npm run dev
```

### T5 — Serial
```bash
cd ~/x/RoboTraceAI/firmware/esp32-dut
export PATH="$HOME/.platformio/penv/bin:$PATH"
pio device list
pio device monitor --port /dev/ttyACM0
```
Use the actual detected port. Commands: 0 normal, 1 tilt, 2 vibration, 3 impact, 4 dropout, h help.

## Checks
```bash
curl -fsS http://localhost:3001/health
curl -fsS http://localhost:3001/api/devices | python3 -m json.tool
hostname -I
```
Expected: device online, IMU near 200 Hz in normal mode, live charts, AI tools respond. If host Wi-Fi IP changes, update firmware config.h Agent IP and reflash or reserve the host address in DHCP. If ROS topics are missing, check Agent logs and reset ESP32. If port 3001 is occupied, inspect `ss -ltnp | grep :3001`; stop the existing server rather than launching a duplicate.

## Shutdown
Stop collector, web and API with Ctrl-C in their respective terminals. Stop Agent with `docker stop robotrace-microros-agent`. Ctrl-C in docker logs only stops log viewing. Serial monitor is optional for telemetry.

## Limitations
Development launcher, not a production supervisor. No automatic service recovery, firmware reconnect guarantee, or boot-time startup. Shell syntax checked; not tested on target host. Existing Docker container configuration is reused. Data and credentials remain local except configured AI API requests.
