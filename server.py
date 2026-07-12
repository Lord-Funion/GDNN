from __future__ import annotations

import json
import mimetypes
import plistlib
import socket
import threading
import time
import uuid
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from level_import import LevelImportError, get_level


ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
LOGS = ROOT / "logs"
HOST = "127.0.0.1"
DEFAULT_PORT = 8765
MAX_POST_BYTES = 32 * 1024 * 1024


class TrainingServer(ThreadingHTTPServer):
    def __init__(self, server_address, handler_cls):
        super().__init__(server_address, handler_cls)
        self.sessions: dict[str, dict[str, object]] = {}
        self.session_lock = threading.Lock()


def json_line(payload: dict) -> str:
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n"


def safe_log_name(value: str) -> str:
    cleaned = "".join(ch for ch in value if ch.isalnum() or ch in ("-", "_", "."))
    return cleaned[:80] or "training"


class Handler(BaseHTTPRequestHandler):
    server_version = "GDNNLocal/1.0"

    def log_message(self, fmt: str, *args) -> None:
        print("[%s] %s" % (self.log_date_time_string(), fmt % args))

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/api/logs":
            return self.send_logs_index()

        if path == "/api/level":
            values = parse_qs(parsed.query).get("id") or []
            try:
                level_id = int(values[0]) if values else 0
            except ValueError:
                return self.send_json(
                    {"ok": False, "error": "Enter a valid Geometry Dash level ID."},
                    status=400,
                )
            if level_id <= 0 or level_id > 999_999_999:
                return self.send_json(
                    {"ok": False, "error": "Enter a valid Geometry Dash level ID."},
                    status=400,
                )
            try:
                level = get_level(level_id)
            except LevelImportError as exc:
                return self.send_json({"ok": False, "error": str(exc)}, status=404)
            return self.send_json({"ok": True, "level": level})

        if path in ("/", "/index.html"):
            return self.send_file(PUBLIC / "index.html")

        if path in ("/converter", "/converter.html"):
            return self.send_file(PUBLIC / "converter.html")

        if path == "/favicon.ico":
            return self.send_file(PUBLIC / "favicon.svg")

        if path.startswith("/logs/"):
            requested = LOGS / path.removeprefix("/logs/")
            return self.send_file(requested, allowed_root=LOGS)

        requested = PUBLIC / path.lstrip("/")
        return self.send_file(requested, allowed_root=PUBLIC)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            payload = self.read_json()
        except ValueError as exc:
            return self.send_json({"ok": False, "error": str(exc)}, status=400)

        if path == "/api/session/start":
            return self.start_session(payload)

        if path == "/api/session/log":
            return self.append_log(payload)

        if path == "/api/session/finish":
            return self.finish_session(payload)

        return self.send_json({"ok": False, "error": "unknown endpoint"}, status=404)

    def read_json(self) -> dict:
        content_length = int(self.headers.get("content-length") or "0")
        if content_length > MAX_POST_BYTES:
            raise ValueError("request too large")
        raw = self.rfile.read(content_length)
        if not raw:
            return {}
        try:
            decoded = raw.decode("utf-8")
            value = json.loads(decoded)
        except Exception as exc:  # noqa: BLE001
            raise ValueError("invalid json") from exc
        if not isinstance(value, dict):
            raise ValueError("json body must be an object")
        return value

    def send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path: Path, allowed_root: Path | None = None) -> None:
        try:
            resolved = path.resolve()
            root = (allowed_root or path.parent).resolve()
            if root not in resolved.parents and resolved != root:
                return self.send_error(403, "Forbidden")
            if not resolved.exists() or not resolved.is_file():
                return self.send_error(404, "Not found")
            mime = mimetypes.guess_type(str(resolved))[0] or "application/octet-stream"
            data = resolved.read_bytes()
        except OSError:
            return self.send_error(500, "Could not read file")

        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_logs_index(self) -> None:
        LOGS.mkdir(exist_ok=True)
        files = []
        for path in sorted(LOGS.glob("*.jsonl"), key=lambda item: item.stat().st_mtime, reverse=True):
            stat = path.stat()
            files.append(
                {
                    "name": path.name,
                    "url": f"logs/{path.name}",
                    "size": stat.st_size,
                    "modified": stat.st_mtime,
                }
            )
        self.send_json({"ok": True, "logs": files})

    def start_session(self, payload: dict) -> None:
        LOGS.mkdir(exist_ok=True)
        session_id = uuid.uuid4().hex[:12]
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        duration_label = str(payload.get("durationLabel") or "0h0m")
        name = safe_log_name(f"training_{stamp}_{duration_label}_{session_id}") + ".jsonl"
        log_path = LOGS / name

        header = {
            "type": "session_start",
            "serverTime": time.time(),
            "sessionId": session_id,
            "logVersion": 2,
            "durationLabel": duration_label,
            "durationMs": payload.get("durationMs"),
            "seed": payload.get("seed"),
            "population": payload.get("population"),
            "settings": payload.get("settings") or {},
            "network": payload.get("network") or {},
        }
        log_path.write_text(json_line(header), encoding="utf-8")

        with self.server.session_lock:
            self.server.sessions[session_id] = {"path": log_path, "started": time.time()}

        self.send_json(
            {
                "ok": True,
                "sessionId": session_id,
                "logFile": str(log_path),
                "logFileName": name,
                "url": f"logs/{name}",
            }
        )

    def append_log(self, payload: dict) -> None:
        session_id = str(payload.get("sessionId") or "")
        events = payload.get("events")
        if not session_id or not isinstance(events, list):
            return self.send_json({"ok": False, "error": "sessionId and events[] required"}, status=400)

        with self.server.session_lock:
            session = self.server.sessions.get(session_id)
        if not session:
            return self.send_json({"ok": False, "error": "unknown session"}, status=404)

        log_path = session["path"]
        assert isinstance(log_path, Path)
        lines = []
        now = time.time()
        for event in events:
            if not isinstance(event, dict):
                continue
            item = dict(event)
            item.setdefault("sessionId", session_id)
            item.setdefault("serverTime", now)
            lines.append(json_line(item))
        if lines:
            with log_path.open("a", encoding="utf-8") as file:
                file.writelines(lines)

        self.send_json({"ok": True, "written": len(lines)})

    def finish_session(self, payload: dict) -> None:
        session_id = str(payload.get("sessionId") or "")
        if not session_id:
            return self.send_json({"ok": False, "error": "sessionId required"}, status=400)

        with self.server.session_lock:
            session = self.server.sessions.pop(session_id, None)
        if not session:
            return self.send_json({"ok": False, "error": "unknown session"}, status=404)

        log_path = session["path"]
        assert isinstance(log_path, Path)
        footer = {
            "type": "session_closed",
            "serverTime": time.time(),
            "sessionId": session_id,
            "reason": payload.get("reason") or "finished",
            "summary": payload.get("summary") or {},
        }
        with log_path.open("a", encoding="utf-8") as file:
            file.write(json_line(footer))

        self.send_json({"ok": True})


def find_port(start: int) -> int:
    port = start
    while port < start + 100:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((HOST, port))
            except OSError:
                port += 1
                continue
            return port
    raise RuntimeError("could not find an open local port")


def main() -> None:
    PUBLIC.mkdir(exist_ok=True)
    LOGS.mkdir(exist_ok=True)
    texture_manifest = PUBLIC / "local-assets" / "gd" / "manifest.json"
    if not texture_manifest.exists():
        try:
            from tools.install_gd_textures import install

            summary = install(quiet=True)
            print(
                "Loaded local Geometry Dash textures "
                f"({summary['frames']} frames, {summary['objects']} mapped objects)."
            )
        except (FileNotFoundError, OSError, ValueError, plistlib.InvalidFileException) as exc:
            print(f"Local Geometry Dash textures unavailable; using canvas fallback: {exc}")
    port = find_port(DEFAULT_PORT)
    address = (HOST, port)
    url = f"http://{HOST}:{port}/"
    server = TrainingServer(address, Handler)

    print("GDNN local trainer")
    print(f"Opening {url}")
    print(f"Logs will be written to {LOGS}")
    print("Press Ctrl+C in this window to stop the server.")
    webbrowser.open(url)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
