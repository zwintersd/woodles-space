"""LRCLIB fallback: exact `/api/get` first, then a fuzzy `/api/search`."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

from .tracks import Track, normalize_artist, normalize_title

BASE_URL = "https://lrclib.net/api"
USER_AGENT = "ytm-lyric-exporter/1.0 (+https://woodles.space)"
DURATION_TOLERANCE = 5


@dataclass
class LyricsResult:
    plain: str | None
    synced: str | None
    instrumental: bool

    @property
    def found(self) -> bool:
        return self.instrumental or bool(self.plain or self.synced)


class HttpResponse(Protocol):
    status_code: int

    def json(self) -> Any: ...


class HttpClient(Protocol):
    def get(self, url: str, params: dict[str, Any] | None = None) -> HttpResponse: ...


def make_client(timeout: float = 10.0) -> HttpClient:
    import httpx

    return httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=timeout, follow_redirects=True)


def _result(entry: dict[str, Any]) -> LyricsResult:
    return LyricsResult(
        plain=(entry.get("plainLyrics") or None),
        synced=(entry.get("syncedLyrics") or None),
        instrumental=bool(entry.get("instrumental")),
    )


def pick_search_result(results: list[dict[str, Any]], duration_seconds: int | None) -> dict[str, Any] | None:
    """First usable result, preferring one within ±5s of the track's length."""
    usable = [r for r in results if isinstance(r, dict) and (r.get("plainLyrics") or r.get("syncedLyrics") or r.get("instrumental"))]
    if not usable:
        return None
    if duration_seconds is not None:
        for entry in usable:
            length = entry.get("duration")
            if isinstance(length, (int, float)) and abs(length - duration_seconds) <= DURATION_TOLERANCE:
                return entry
    return usable[0]


class LrclibClient:
    """Looks a track up on LRCLIB; never raises for a miss, only for a broken client."""

    def __init__(self, http: HttpClient | None = None) -> None:
        self.http = http or make_client()

    def get_exact(self, title: str, artist: str, album: str | None, duration: int | None) -> LyricsResult | None:
        params: dict[str, Any] = {"track_name": title, "artist_name": artist}
        if album:
            params["album_name"] = album
        if duration:
            params["duration"] = duration
        response = self.http.get(f"{BASE_URL}/get", params=params)
        if response.status_code != 200:
            return None
        body = response.json()
        if not isinstance(body, dict):
            return None
        result = _result(body)
        return result if result.found else None

    def search(self, title: str, artist: str, duration: int | None) -> LyricsResult | None:
        response = self.http.get(f"{BASE_URL}/search", params={"track_name": title, "artist_name": artist})
        if response.status_code != 200:
            return None
        body = response.json()
        entry = pick_search_result(body if isinstance(body, list) else [], duration)
        return _result(entry) if entry else None

    def lookup(self, track: Track) -> LyricsResult | None:
        """Exact match, then search as-is, then search with the title and artist tidied."""
        if not track.title or not track.primary_artist:
            return None
        artist = track.primary_artist
        result = self.get_exact(track.title, artist, track.album, track.duration_seconds)
        if result:
            return result
        result = self.search(track.title, artist, track.duration_seconds)
        if result:
            return result
        title, tidy_artist = normalize_title(track.title), normalize_artist(artist)
        if (title, tidy_artist) != (track.title, artist):
            return self.search(title, tidy_artist, track.duration_seconds)
        return None
