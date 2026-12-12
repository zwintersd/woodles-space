"""Writers: annotation-ready Markdown, structured JSON, and a woodles Collection."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .tracks import Track

EXPORT_DIR = Path(__file__).resolve().parent.parent / "exports"

_ILLEGAL = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}


def sanitize_filename(name: str, fallback: str = "playlist", max_length: int = 120) -> str:
    """A name safe on Windows, macOS and Linux: no `<>:"/\\|?*`, no trailing dots, no reserved device names."""
    cleaned = _ILLEGAL.sub("_", name or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip().strip(".").strip()
    cleaned = cleaned[:max_length].rstrip(" .")
    if not cleaned or set(cleaned) <= {"_", " "}:
        cleaned = fallback
    if cleaned.split(".")[0].upper() in _RESERVED:
        cleaned = f"_{cleaned}"
    return cleaned


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def build_json(playlist: str, tracks: list[Track], exported_at: str) -> dict[str, Any]:
    return {
        "playlist": playlist,
        "exported_at": exported_at,
        "track_count": len(tracks),
        "tracks": [track.to_dict() for track in tracks],
    }


def _badge(track: Track) -> str:
    if track.is_instrumental:
        return f"`instrumental · {track.lyrics_source}`" if track.lyrics_source else "`instrumental`"
    if not track.lyrics_source:
        return "`no lyrics`"
    return f"`{track.lyrics_source} · {track.lyrics_provider}`" if track.lyrics_provider else f"`{track.lyrics_source}`"


def build_markdown(playlist: str, tracks: list[Track], exported_at: str) -> str:
    lines = [f"# {playlist}", "", f"*{len(tracks)} tracks · exported {exported_at}*", "", "---", ""]
    for track in tracks:
        lines.append(f"## {track.index}. {track.title} — {track.artist_line}")
        lines.append("")
        meta = [f"⏱ {track.duration}" if track.duration else None,
                f"💿 {track.album}" if track.album else None,
                f"[▶ YouTube Music]({track.url})" if track.url else None,
                _badge(track)]
        lines.append(" · ".join(part for part in meta if part))
        lines += ["", "### Lyrics", ""]
        if track.is_instrumental:
            lines.append("*Instrumental track.*")
        elif track.lyrics:
            # Two trailing spaces keep each lyric line its own line in rendered Markdown.
            lines.extend(f"{line}  " if line.strip() else "" for line in track.lyrics.strip().splitlines())
        else:
            lines.append("*Lyrics unavailable.*")
        lines += ["", "### Notes & Annotations", "", "- ", "", "---", ""]
    return "\n".join(lines)


# --- woodles.space Collections -------------------------------------------------
# Data (`/data`, or a Collection in HomeSuite) imports a `woodles-persistence`
# envelope around `{ collections: [...] }`; see packages/collections. Ids are
# re-minted on import, so these only need to be unique within the file.

_TINTS = ["#e8dff0", "#f5e5d9", "#e0ece5", "#e5eafa", "#f4ebc9"]
SOURCE_OPTIONS = [("opt-ytmusic", "YouTube Music"), ("opt-lrclib", "LRCLIB"), ("opt-instrumental", "Instrumental"), ("opt-none", "None")]

# (id, name, type, width)
COLLECTION_FIELDS: list[tuple[str, str, str, int]] = [
    ("field-primary-title", "Title", "text", 240),
    ("field-artists", "Artists", "text", 180),
    ("field-album", "Album", "text", 180),
    ("field-number", "#", "number", 72),
    ("field-duration", "Duration", "text", 90),
    ("field-lyrics-source", "Lyrics source", "select", 130),
    ("field-link", "Link", "url", 200),
    ("field-lyrics", "Lyrics", "text", 360),
    ("field-synced", "Synced lyrics", "text", 240),
    ("field-notes", "Notes", "text", 280),
]


def _source_option(track: Track) -> str:
    if track.is_instrumental:
        return "opt-instrumental"
    return {"ytmusic": "opt-ytmusic", "lrclib": "opt-lrclib"}.get(track.lyrics_source or "", "opt-none")


def build_collection(playlist: str, tracks: list[Track], exported_at: str) -> dict[str, Any]:
    """One Collection: a row per track, Notes left empty for annotating in the table."""
    fields = []
    for field_id, name, kind, _ in COLLECTION_FIELDS:
        entry: dict[str, Any] = {"id": field_id, "name": name, "type": kind, "primary": field_id.startswith("field-primary"), "createdAt": exported_at}
        if kind == "select":
            entry["config"] = {"options": [{"id": oid, "label": label, "tint": _TINTS[i % len(_TINTS)]} for i, (oid, label) in enumerate(SOURCE_OPTIONS)]}
        fields.append(entry)
    records = []
    for track in tracks:
        records.append({
            "id": f"record-{track.index}",
            "values": {
                "field-primary-title": track.title,
                "field-artists": ", ".join(track.artists) or None,
                "field-album": track.album,
                "field-number": track.index,
                "field-duration": track.duration,
                "field-lyrics-source": _source_option(track),
                "field-link": track.url,
                "field-lyrics": track.lyrics,
                "field-synced": track.synced_lyrics,
                "field-notes": None,
            },
            "createdAt": exported_at,
            "updatedAt": exported_at,
        })
    has_synced = any(track.synced_lyrics for track in tracks)
    collection = {
        "id": f"collection-ytm-{sanitize_filename(playlist).lower().replace(' ', '-')}",
        "title": playlist,
        "fields": fields,
        "records": records,
        "views": {"table": {
            "columnOrder": [field_id for field_id, *_ in COLLECTION_FIELDS],
            "columnWidths": {field_id: width for field_id, _, _, width in COLLECTION_FIELDS},
            "frozenColumns": 1,
            "hiddenFields": [] if has_synced else ["field-synced"],
        }},
        "createdAt": exported_at,
        "updatedAt": exported_at,
    }
    return {"woodles": "woodles-persistence", "schemaVersion": 1, "savedAt": exported_at, "data": {"collections": [collection]}}


def write_exports(playlist: str, tracks: list[Track], out_dir: Path = EXPORT_DIR, exported_at: str | None = None) -> dict[str, Path]:
    """Writes `<name>.json`, `<name>.md` and `<name>.collection.json`; returns their paths."""
    stamp = exported_at or now_iso()
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = sanitize_filename(playlist)
    paths = {
        "json": out_dir / f"{stem}.json",
        "markdown": out_dir / f"{stem}.md",
        "collection": out_dir / f"{stem}.collection.json",
    }
    paths["json"].write_text(json.dumps(build_json(playlist, tracks, stamp), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    paths["markdown"].write_text(build_markdown(playlist, tracks, stamp), encoding="utf-8")
    paths["collection"].write_text(json.dumps(build_collection(playlist, tracks, stamp), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return paths
