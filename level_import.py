from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "level-cache"
DATASET = "yusp48/geometry-dash-levels"
DATASET_BASE = "https://datasets-server.huggingface.co"
OFFICIAL_LEVEL_URL = "https://www.boomlings.com/database/downloadGJLevel22.php"
MAX_REMOTE_BYTES = 32 * 1024 * 1024


class LevelImportError(RuntimeError):
    pass


def get_level(level_id: int) -> dict:
    if level_id <= 0 or level_id > 999_999_999:
        raise LevelImportError("Enter a valid Geometry Dash level ID.")

    CACHE.mkdir(exist_ok=True)
    cache_path = CACHE / f"{level_id}.json"
    if cache_path.is_file():
        try:
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
            if cached.get("encodedLevel"):
                cached["cached"] = True
                return cached
        except (OSError, json.JSONDecodeError):
            pass

    errors = []
    for fetcher in (fetch_preview_level, fetch_official_level, fetch_dataset_level):
        try:
            level = fetcher(level_id)
        except LevelImportError as exc:
            errors.append(str(exc))
            continue
        if level:
            cache_path.write_text(json.dumps(level, separators=(",", ":")), encoding="utf-8")
            return level

    detail = errors[-1] if errors else "Level data was unavailable."
    raise LevelImportError(f"Could not import level {level_id}. {detail}")


def fetch_preview_level(level_id: int) -> dict | None:
    query = urllib.parse.urlencode(
        {"dataset": DATASET, "config": "default", "split": "train"}
    )
    payload = request_json(f"{DATASET_BASE}/first-rows?{query}", timeout=30)
    for item in payload.get("rows", []):
        row = item.get("row") or {}
        if int(row.get("level_id") or 0) != level_id:
            continue
        if "level_string" in (item.get("truncated_cells") or []):
            return None
        return dataset_record(row, "Geometry Dash Level Dataset preview")
    return None


def fetch_dataset_level(level_id: int) -> dict | None:
    query = urllib.parse.urlencode(
        {
            "dataset": DATASET,
            "config": "default",
            "split": "train",
            "where": f'"level_id"={level_id}',
            "offset": 0,
            "length": 1,
        }
    )
    url = f"{DATASET_BASE}/filter?{query}"
    last_error = "The rated-level index is unavailable."
    for attempt in range(3):
        try:
            payload = request_json(url, timeout=45)
        except LevelImportError as exc:
            last_error = str(exc)
            if attempt < 2:
                time.sleep(1.0)
                continue
            raise LevelImportError(last_error) from exc
        rows = payload.get("rows") or []
        if not rows:
            return None
        item = rows[0]
        if "level_string" in (item.get("truncated_cells") or []):
            raise LevelImportError("That level is too large for the public dataset viewer.")
        return dataset_record(item.get("row") or {}, "Geometry Dash Level Dataset")
    raise LevelImportError(last_error)


def fetch_official_level(level_id: int) -> dict | None:
    body = urllib.parse.urlencode(
        {
            "gameVersion": 22,
            "binaryVersion": 45,
            "gdw": 0,
            "levelID": level_id,
            "inc": 1,
            "extras": 0,
            "secret": "Wmfd2893gb7",
        }
    ).encode("ascii")
    request = urllib.request.Request(
        OFFICIAL_LEVEL_URL,
        data=body,
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": "",
        },
    )
    text = request_text(request, timeout=15)
    if text.strip() == "-1":
        return None
    if text.lstrip().startswith("<"):
        raise LevelImportError("The official Geometry Dash server rejected the request.")
    values = text.split("#", 1)[0].split(":")
    fields = dict(zip(values[::2], values[1::2]))
    encoded = fields.get("4", "")
    if not encoded:
        return None
    return {
        "id": int(fields.get("1") or level_id),
        "name": fields.get("2") or f"Level {level_id}",
        "stars": int(fields.get("18") or 0),
        "likes": int(fields.get("14") or 0),
        "length": int(fields.get("15") or 0),
        "encodedLevel": encoded,
        "encoding": "gzip-base64",
        "source": "Official Geometry Dash server",
        "sourceUrl": "https://www.boomlings.com/database/",
    }


def dataset_record(row: dict, source: str) -> dict:
    encoded = str(row.get("level_string") or "")
    if not encoded:
        raise LevelImportError("The public dataset record has no level layout.")
    return {
        "id": int(row.get("level_id") or 0),
        "name": str(row.get("level_name") or "Untitled"),
        "stars": int(row.get("stars") or 0),
        "likes": int(row.get("likes") or 0),
        "length": int(row.get("length") or row.get("level_length") or 0),
        "encodedLevel": encoded,
        "encoding": "gzip-base64",
        "source": source,
        "sourceUrl": "https://huggingface.co/datasets/yusp48/geometry-dash-levels",
    }


def request_json(url: str, timeout: int) -> dict:
    request = urllib.request.Request(url, headers={"User-Agent": "GDNN level importer/1.0"})
    text = request_text(request, timeout=timeout)
    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        raise LevelImportError("The level source returned invalid JSON.") from exc
    if not isinstance(payload, dict):
        raise LevelImportError("The level source returned an invalid response.")
    if payload.get("error"):
        raise LevelImportError(str(payload["error"]))
    return payload


def request_text(request: urllib.request.Request, timeout: int) -> str:
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read(MAX_REMOTE_BYTES + 1)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise LevelImportError("The remote level source could not be reached.") from exc
    if len(body) > MAX_REMOTE_BYTES:
        raise LevelImportError("That level is too large to import safely.")
    return body.decode("utf-8", errors="replace")
