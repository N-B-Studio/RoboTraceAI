#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SESSION=robotrace
AGENT=robotrace-microros-agent
case "${1:-start}" in
 stop) tmux kill-session -t "$SESSION" 2>/dev/null || true; docker stop "$AGENT" >/dev/null 2>&1 || true; exit 0;;
 status) tmux list-windows -t "$SESSION" || true; docker ps -a --filter "name=$AGENT"; curl -fsS http://127.0.0.1:3001/health || true; echo; exit 0;;
 attach) exec tmux attach -t "$SESSION";;
 start) ;;
 *) echo 'Usage: ./run.sh {start|stop|status|attach}'; exit 2;;
esac
command -v tmux >/dev/null || { echo 'Install tmux: sudo apt install tmux'; exit 1; }
if tmux has-session -t "$SESSION" 2>/dev/null; then exec tmux attach -t "$SESSION"; fi
[[ -f "$ROOT/apps/api/.env" ]] || { echo 'Missing apps/api/.env'; exit 1; }
[[ -f "$ROOT/services/data-engine/.venv/bin/activate" ]] || { echo 'Missing Python venv'; exit 1; }
docker info >/dev/null
if curl -fsS --max-time 2 http://127.0.0.1:3001/health >/dev/null 2>&1; then echo 'API already running; stop existing manual processes first.'; exit 1; fi
if docker container inspect "$AGENT" >/dev/null 2>&1; then
 docker start "$AGENT" >/dev/null
else
 docker run -d --name "$AGENT" --network host --ipc host -e ROS_DOMAIN_ID=0 microros/micro-ros-agent:jazzy udp4 --port 8888 -v4 >/dev/null
fi
mkdir -p "$ROOT/data"
if [[ -s "$ROOT/data/ros2-session.jsonl" ]]; then cp "$ROOT/data/ros2-session.jsonl" "$ROOT/data/session-$(date +%Y%m%d-%H%M%S-%N).jsonl"; fi
tmux new-session -d -s "$SESSION" -n agent -c "$ROOT"
tmux set-option -t "$SESSION" remain-on-exit on
tmux send-keys -t "$SESSION:agent" 'docker logs -f robotrace-microros-agent' C-m
tmux new-window -t "$SESSION" -n api -c "$ROOT/apps/api"
tmux send-keys -t "$SESSION:api" 'npm run dev' C-m
for i in $(seq 1 30); do curl -fsS --max-time 1 http://127.0.0.1:3001/health >/dev/null 2>&1 && break; sleep 1; done
if ! curl -fsS --max-time 2 http://127.0.0.1:3001/health >/dev/null; then echo 'API failed readiness check; inspect tmux attach -t robotrace'; exit 1; fi
tmux new-window -t "$SESSION" -n collector -c "$ROOT"
tmux send-keys -t "$SESSION:collector" 'source setup-env.sh && export ROS_AUTOMATIC_DISCOVERY_RANGE=SUBNET && python services/data-engine/adapters/ros2/subscriber.py' C-m
tmux new-window -t "$SESSION" -n web -c "$ROOT/apps/web"
tmux send-keys -t "$SESSION:web" 'npm run dev' C-m
tmux new-window -t "$SESSION" -n serial -c "$ROOT/firmware/esp32-dut"
PORT="${ESP32_PORT:-}"
if [[ -z "$PORT" ]]; then shopt -s nullglob; ports=(/dev/ttyACM*); if [[ ${#ports[@]} -eq 1 ]]; then PORT="${ports[0]}"; fi; fi
if [[ -n "$PORT" && -c "$PORT" ]]; then
 printf -v quoted '%q' "$PORT"
 tmux send-keys -t "$SESSION:serial" "export PATH=\"\$HOME/.platformio/penv/bin:\$PATH\"; pio device monitor --port $quoted" C-m
else
 tmux send-keys -t "$SESSION:serial" 'export PATH="$HOME/.platformio/penv/bin:$PATH"; pio device list; echo "Select port: pio device monitor --port /dev/ttyACM0"' C-m
fi
tmux select-window -t "$SESSION:web"
exec tmux attach -t "$SESSION"
