"""YouTube Music: browser-header auth, playlists, tracks, and primary lyrics."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .tracks import Track, track_from_ytm

PROJECT_ROOT = Path(__file__).resolve().parent.parent
AUTH_FILE = PROJECT_ROOT / "browser.json"
LIKED_SONGS = "LM"

AUTH_INSTRUCTIONS = f"""
No browser.json found at {AUTH_FILE}

To create it (one time, takes a minute):
  1. Open https://music.youtube.com in a desktop browser, signed in.
  2. Open DevTools (F12) → Network tab, and filter for "browse".
  3. Click around (e.g. open Library) until a POST request to /browse appears.
  4. Copy its request headers:
       Chrome/Edge: right-click the request → Copy → Copy request headers
       Firefox:     right-click → Copy Value → Copy Request Headers
  5. In this folder, with the virtualenv active, run:
       ytmusicapi browser
     paste the headers, then press Enter and Ctrl-D (Ctrl-Z then Enter on Windows).
  6. Move the generated browser.json here if it was written elsewhere.

browser.json holds your session cookie — it is gitignored; never share or commit it.
""".strip()


def auth_file_exists(path: Path = AUTH_FILE) -> bool:
    return path.is_file()


class YTMClient:
    """A thin wrapper so the CLI depends on four calls, not the whole ytmusicapi surface."""

    def __init__(self, auth_path: Path = AUTH_FILE, api: Any | None = None) -> None:
        if api is None:
            from ytmusicapi import YTMusic

            api = YTMusic(str(auth_path))
        self.api = api

    def list_sources(self, limit: int = 100) -> list[dict[str, Any]]:
        """Liked Songs first, then library playlists: `{id, title, count}`."""
        sources: list[dict[str, Any]] = [{"id": LIKED_SONGS, "title": "Liked Songs", "count": None}]
        for item in self.api.get_library_playlists(limit=limit) or []:
            playlist_id = item.get("playlistId")
            if not playlist_id or playlist_id == LIKED_SONGS:
                continue
            sources.append({"id": playlist_id, "title": item.get("title") or "Untitled playlist", "count": item.get("count")})
        return sources

    def fetch_tracks(self, playlist_id: str) -> list[Track]:
        if playlist_id == LIKED_SONGS:
            data = self.api.get_liked_songs(limit=None)
        else:
            data = self.api.get_playlist(playlist_id, limit=None)
        items = (data or {}).get("tracks") or []
        return [track_from_ytm(item, index) for index, item in enumerate(items, start=1) if isinstance(item, dict)]

    def fetch_lyrics(self, video_id: str, timestamps: bool) -> tuple[str | None, str | None, str | None]:
        """`(plain, synced_lrc, provider)` from YouTube Music, or Nones when it has none."""
        watch = self.api.get_watch_playlist(videoId=video_id)
        browse_id = (watch or {}).get("lyrics")
        if not browse_id:
            return None, None, None
        data = self.api.get_lyrics(browse_id, timestamps=timestamps)
        if not data:
            return None, None, None
        provider = data.get("source") or None
        if provider:
            provider = provider.removeprefix("Source: ").strip() or None
        lyrics = data.get("lyrics")
        if timestamps and data.get("hasTimestamps") and isinstance(lyrics, list):
            plain = "\n".join(getattr(line, "text", "") for line in lyrics) or None
            synced = "\n".join(to_lrc_line(getattr(line, "start_time", 0), getattr(line, "text", "")) for line in lyrics) or None
            return plain, synced, provider
        if isinstance(lyrics, str) and lyrics.strip():
            return lyrics, None, provider
        return None, None, None


def to_lrc_line(start_ms: int, text: str) -> str:
    """`12340, "hi"` → `"[00:12.34] hi"`."""
    total = max(0, int(start_ms)) // 10
    minutes, rest = divmod(total, 6000)
    seconds, hundredths = divmod(rest, 100)
    return f"[{minutes:02d}:{seconds:02d}.{hundredths:02d}] {text}".rstrip()
