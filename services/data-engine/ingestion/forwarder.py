
import json
import queue
import threading
import urllib.request


class TelemetryForwarder:
    def __init__(
        self,
        url="http://127.0.0.1:3001/api/telemetry",
        interval=0.1,
        max_queue_size=2000,
    ):
        self.url = url
        self.interval = interval

        self.queue = queue.Queue(maxsize=max_queue_size)
        self.stop_event = threading.Event()

        self.sent = 0
        self.dropped = 0
        self.failed = 0

        self.worker = threading.Thread(
            target=self._run,
            daemon=True,
        )

        self.worker.start()

    def submit(self, message):
        try:
            self.queue.put_nowait(message)
        except queue.Full:
            self.dropped += 1

    def _run(self):
        while not self.stop_event.wait(self.interval):
            self._flush()

    def _flush(self):
        batch = []

        while len(batch) < 500:
            try:
                batch.append(self.queue.get_nowait())
            except queue.Empty:
                break

        if not batch:
            return

        try:
            body = json.dumps(batch).encode("utf-8")

            request = urllib.request.Request(
                self.url,
                data=body,
                headers={
                    "Content-Type": "application/json"
                },
                method="POST",
            )

            with urllib.request.urlopen(
                request,
                timeout=0.5,
            ) as response:
                response.read()

            self.sent += len(batch)

        except Exception as error:
            self.failed += len(batch)

            print(
                f"[Forwarder] Failed batch: "
                f"{len(batch)} messages | {error}"
            )

    def close(self):
        self.stop_event.set()
        self.worker.join(timeout=2.0)

        print(
            f"[Forwarder] sent={self.sent} "
            f"dropped={self.dropped} "
            f"failed={self.failed} "
            f"pending={self.queue.qsize()}"
        )
