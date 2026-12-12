"""The track record every module shares, and the pure helpers that build it."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

WATCH_URL = "https://music.youtube.com/watch?v={video_id}"


@dataclass
class Track:
    """One playlist entry, plus whatever the lyrics pipeline found for it."""

    index: int
    title: str
    artists: list[str]
    album: str | None = None
    duration: str | None = None
    duration_seconds: int | None = None
    videoId: str | None = None
    url: str | None = None
    is_instrumental: bool = False
    lyrics: str | None = None
    synced_lyrics: str | None = None
    lyrics_source: str | None = None
    lyrics_provider: str | None = None
    annotations: list[str] = field(default_factory=list)

    @property
    def primary_artist(self) -> str:
        return self.artists[0] if self.artists else ""

    @property
    def artist_line(self) -> str:
        return ", ".join(self.artists) if self.artists else "Unknown artist"

    @property
    def status(self) -> str:
        """The progress tag: where lyrics came from, or why there are none."""
        if self.is_instrumental:
            return "instrumental"
        return self.lyrics_source or "unavailable"

    def to_dict(self) -> dict[str, Any]:
        return {
            "index": self.index,
            "title": self.title,
            "artists": list(self.artists),
            "album": self.album,
            "duration": self.duration,
            "duration_seconds": self.duration_seconds,
            "videoId": self.videoId,
            "url": self.url,
            "is_instrumental": self.is_instrumental,
            "lyrics": self.lyrics,
            "synced_lyrics": self.synced_lyrics,
            "lyrics_source": self.lyrics_source,
            "lyrics_provider": self.lyrics_provider,
            "annotations": list(self.annotations),
        }


def parse_duration(value: str | None) -> int | None:
    """`"3:42"` → 222, `"1:02:03"` → 3723; anything else → None."""
    if not value or not isinstance(value, str):
        return None
    parts = value.strip().split(":")
    if not 2 <= len(parts) <= 3 or not all(part.isdigit() for part in parts):
        return None
    seconds = 0
    for part in parts:
        seconds = seconds * 60 + int(part)
    return seconds


def track_from_ytm(raw: dict[str, Any], index: int) -> Track:
    """Normalize a ytmusicapi playlist item; every key it reads may be missing."""
    artists = [a.get("name") for a in raw.get("artists") or [] if isinstance(a, dict) and a.get("name")]
    album = raw.get("album")
    album_name = album.get("name") if isinstance(album, dict) else (album if isinstance(album, str) else None)
    duration = raw.get("duration") or None
    seconds = raw.get("duration_seconds")
    if not isinstance(seconds, int):
        seconds = parse_duration(duration)
    video_id = raw.get("videoId") or None
    return Track(
        index=index,
        title=(raw.get("title") or "Untitled").strip(),
        artists=artists,
        album=album_name or None,
        duration=duration,
        duration_seconds=seconds,
        videoId=video_id,
        url=WATCH_URL.format(video_id=video_id) if video_id else None,
    )


_TAG = re.compile(
    r"\s*[\(\[][^\)\]]*\b(official|audio|video|lyrics?|visuali[sz]er|remaster(ed)?|explicit|clean|"
    r"live|mono|stereo|version|edit|hd|hq|bonus|deluxe)\b[^\)\]]*[\)\]]\s*",
    re.IGNORECASE,
)
_DASH_TAG = re.compile(r"\s+-\s+(\d{4}\s+)?remaster(ed)?(\s+\d{4})?.*$", re.IGNORECASE)
_FEAT = re.compile(r"\s*[\(\[]?\b(feat\.?|ft\.?|featuring)\s.*$", re.IGNORECASE)


def normalize_title(title: str) -> str:
    """Strip the decorations lyric databases don't index: `(Official Audio)`, `[Explicit]`, `- 2011 Remaster`, `feat. …`."""
    cleaned = _TAG.sub(" ", title)
    cleaned = _DASH_TAG.sub("", cleaned)
    cleaned = _FEAT.sub("", cleaned)
    return re.sub(r"\s{2,}", " ", cleaned).strip() or title.strip()


def normalize_artist(artist: str) -> str:
    """`"Artist - Topic"` → `"Artist"`; `"A & B"` keeps `"A"` only when the search fails on both."""
    cleaned = re.sub(r"\s*-\s*Topic$", "", artist.strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"VEVO$", "", cleaned).strip()
    return cleaned or artist.strip()
