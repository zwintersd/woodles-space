"""Interactive CLI: pick a playlist, fetch lyrics, write the exports.

Run from the project folder: `python -m src.main`.
"""

from __future__ import annotations

import sys
import time
from typing import Callable

from .exporter import write_exports
from .lrclib import LrclibClient
from .tracks import Track
from .ytm_client import AUTH_INSTRUCTIONS, YTMClient, auth_file_exists

PACING_SECONDS = 0.4


def ask_yes_no(prompt: str, default: bool = True, read: Callable[[str], str] = input) -> bool:
    hint = "Y/n" if default else "y/N"
    while True:
        answer = read(f"{prompt} [{hint}] ").strip().lower()
        if not answer:
            return default
        if answer in {"y", "yes"}:
            return True
        if answer in {"n", "no"}:
            return False


def ask_choice(count: int, read: Callable[[str], str] = input) -> int:
    while True:
        answer = read(f"Pick a source [0-{count - 1}]: ").strip()
        if answer.isdigit() and 0 <= int(answer) < count:
            return int(answer)
        print("  Not one of the listed numbers.")


def fill_lyrics(track: Track, ytm: YTMClient | None, lrclib: LrclibClient | None, timestamps: bool) -> None:
    """YouTube Music first, LRCLIB second; a failure in either just moves on."""
    if ytm and track.videoId:
        try:
            plain, synced, provider = ytm.fetch_lyrics(track.videoId, timestamps)
            if plain or synced:
                track.lyrics, track.lyrics_source, track.lyrics_provider = plain, "ytmusic", provider
                track.synced_lyrics = synced if timestamps else None
                return
        except Exception as error:  # noqa: BLE001 — one bad track never stops an export
            print(f"    ytmusic lookup failed: {error}", file=sys.stderr)
    if lrclib:
        try:
            result = lrclib.lookup(track)
        except Exception as error:  # noqa: BLE001
            print(f"    lrclib lookup failed: {error}", file=sys.stderr)
            return
        if result:
            track.lyrics_source = "lrclib"
            track.is_instrumental = result.instrumental and not (result.plain or result.synced)
            track.lyrics = result.plain
            track.synced_lyrics = result.synced if timestamps else None


def run_lyrics(tracks: list[Track], ytm: YTMClient | None, lrclib: LrclibClient | None, timestamps: bool,
               pacing: float = PACING_SECONDS, sleep: Callable[[float], None] = time.sleep) -> None:
    total = len(tracks)
    for position, track in enumerate(tracks, start=1):
        fill_lyrics(track, ytm, lrclib, timestamps)
        print(f"[{position}/{total}] {track.title} — {track.artist_line} [{track.status}]")
        if position < total and pacing:
            sleep(pacing)


def main() -> int:
    if not auth_file_exists():
        print(AUTH_INSTRUCTIONS)
        return 1
    try:
        ytm = YTMClient()
        sources = ytm.list_sources()
    except Exception as error:  # noqa: BLE001
        print(f"Could not reach YouTube Music with browser.json: {error}\n"
              "The session may have expired — regenerate browser.json with `ytmusicapi browser`.")
        return 1

    print("\nYour sources:")
    for number, source in enumerate(sources):
        count = f" ({source['count']} tracks)" if source.get("count") else ""
        print(f"  [{number}] {source['title']}{count}")
    source = sources[ask_choice(len(sources))]
    want_lyrics = ask_yes_no("Fetch lyrics?")
    timestamps = want_lyrics and ask_yes_no("Also save synced (timestamped) lyrics when available?", default=False)

    print(f"\nFetching “{source['title']}”…")
    try:
        tracks = ytm.fetch_tracks(source["id"])
    except Exception as error:  # noqa: BLE001
        print(f"Could not load that playlist: {error}")
        return 1
    if not tracks:
        print("That playlist is empty — nothing to export.")
        return 0

    if want_lyrics:
        run_lyrics(tracks, ytm, LrclibClient(), timestamps)

    paths = write_exports(source["title"], tracks)
    found = sum(1 for t in tracks if t.lyrics)
    print(f"\n{len(tracks)} tracks, lyrics for {found}.")
    for label, path in paths.items():
        print(f"  {label:<10} {path}")
    print("\nTo annotate in woodles.space: open any Collection (in /data or HomeSuite) → ⇧ Import → the .collection.json file.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nStopped.")
        sys.exit(130)
