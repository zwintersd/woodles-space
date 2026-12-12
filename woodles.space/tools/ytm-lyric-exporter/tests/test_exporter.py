"""Offline tests: no network, no browser.json. Run with `python -m unittest` from the project folder."""

from __future__ import annotations

import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from typing import Any
from unittest import mock

from src import main as cli
from src.exporter import build_collection, build_json, build_markdown, sanitize_filename, write_exports
from src.lrclib import LrclibClient, pick_search_result
from src.tracks import Track, normalize_artist, normalize_title, parse_duration, track_from_ytm
from src.ytm_client import LIKED_SONGS, YTMClient, to_lrc_line

STAMP = "2026-12-12T12:00:00Z"
FIXTURE = Path(__file__).parent / "fixtures" / "sample.collection.json"


class Response:
    def __init__(self, status: int, body: Any = None) -> None:
        self.status_code, self._body = status, body

    def json(self) -> Any:
        return self._body


class FakeHttp:
    """Answers by path; records every call so tests can assert the fallback order."""

    def __init__(self, routes: dict[str, list[Response]]) -> None:
        self.routes, self.calls = routes, []

    def get(self, url: str, params: dict[str, Any] | None = None) -> Response:
        path = url.rsplit("/", 1)[-1]
        self.calls.append((path, dict(params or {})))
        queue = self.routes.get(path) or [Response(404)]
        return queue.pop(0) if len(queue) > 1 else queue[0]


def sample_tracks() -> list[Track]:
    return [
        Track(1, "Song One", ["Artist A", "Artist B"], "Album", "3:42", 222, "abc123", "https://music.youtube.com/watch?v=abc123",
              lyrics="line one\n\nline two", synced_lyrics="[00:01.00] line one", lyrics_source="ytmusic", lyrics_provider="Musixmatch"),
        Track(2, "Interlude", ["Artist A"], None, "1:05", 65, "def456", "https://music.youtube.com/watch?v=def456",
              is_instrumental=True, lyrics_source="lrclib"),
        Track(3, "Lost Track", [], None, None, None, None, None),
    ]


class DurationTests(unittest.TestCase):
    def test_formats(self) -> None:
        self.assertEqual(parse_duration("3:42"), 222)
        self.assertEqual(parse_duration("0:07"), 7)
        self.assertEqual(parse_duration("1:02:03"), 3723)

    def test_rejects_garbage(self) -> None:
        for value in (None, "", "3", "a:bc", "1:2:3:4", "3:-1"):
            self.assertIsNone(parse_duration(value), value)


class SanitizeTests(unittest.TestCase):
    def test_strips_illegal_characters(self) -> None:
        self.assertEqual(sanitize_filename('Mix: <Best>/"Of"\\2024|?*'), "Mix_ _Best___Of__2024___")

    def test_edges(self) -> None:
        self.assertEqual(sanitize_filename("   ...  "), "playlist")
        self.assertEqual(sanitize_filename("???"), "playlist")
        self.assertEqual(sanitize_filename("CON"), "_CON")
        self.assertEqual(sanitize_filename("trailing dot."), "trailing dot")
        self.assertLessEqual(len(sanitize_filename("x" * 500)), 120)
        self.assertEqual(sanitize_filename("Café ☕ mix"), "Café ☕ mix")


class TrackTests(unittest.TestCase):
    def test_missing_fields_are_safe(self) -> None:
        track = track_from_ytm({"title": " Hi ", "artists": None, "album": None}, 4)
        self.assertEqual((track.title, track.artists, track.album, track.videoId, track.url), ("Hi", [], None, None, None))
        self.assertEqual(track.artist_line, "Unknown artist")
        self.assertEqual(track.status, "unavailable")

    def test_full_item(self) -> None:
        track = track_from_ytm({"title": "T", "artists": [{"name": "A"}, {"id": "x"}], "album": {"name": "Al"},
                                "duration": "1:00:01", "videoId": "v1"}, 1)
        self.assertEqual(track.artists, ["A"])
        self.assertEqual(track.duration_seconds, 3601)
        self.assertEqual(track.url, "https://music.youtube.com/watch?v=v1")

    def test_normalization(self) -> None:
        self.assertEqual(normalize_title("Song (Official Audio)"), "Song")
        self.assertEqual(normalize_title("Song [Explicit]"), "Song")
        self.assertEqual(normalize_title("Song (2011 Remastered Version)"), "Song")
        self.assertEqual(normalize_title("Song - 2011 Remaster"), "Song")
        self.assertEqual(normalize_title("Song (feat. Someone)"), "Song")
        self.assertEqual(normalize_title("Love (Is All)"), "Love (Is All)")
        self.assertEqual(normalize_artist("Artist - Topic"), "Artist")


class LrclibTests(unittest.TestCase):
    def track(self) -> Track:
        return Track(1, "Song (Official Audio)", ["Artist - Topic"], "Album", "3:42", 222)

    def test_exact_match_wins(self) -> None:
        http = FakeHttp({"get": [Response(200, {"plainLyrics": "hello", "syncedLyrics": "[00:01.00] hello", "instrumental": False})]})
        result = LrclibClient(http).lookup(self.track())
        self.assertEqual((result.plain, result.synced), ("hello", "[00:01.00] hello"))
        self.assertEqual(http.calls[0], ("get", {"track_name": "Song (Official Audio)", "artist_name": "Artist - Topic", "album_name": "Album", "duration": 222}))
        self.assertEqual(len(http.calls), 1)

    def test_falls_back_to_search_then_normalized_search(self) -> None:
        http = FakeHttp({"get": [Response(404)], "search": [Response(200, []), Response(200, [{"plainLyrics": "found", "duration": 222}])]})
        result = LrclibClient(http).lookup(self.track())
        self.assertEqual(result.plain, "found")
        self.assertEqual([c[0] for c in http.calls], ["get", "search", "search"])
        self.assertEqual(http.calls[2][1], {"track_name": "Song", "artist_name": "Artist"})

    def test_instrumental_is_a_hit(self) -> None:
        http = FakeHttp({"get": [Response(200, {"plainLyrics": None, "syncedLyrics": None, "instrumental": True})]})
        result = LrclibClient(http).lookup(self.track())
        self.assertTrue(result.instrumental and result.found)

    def test_search_prefers_close_duration(self) -> None:
        results = [{"plainLyrics": "far", "duration": 300}, {"plainLyrics": None, "syncedLyrics": None}, {"syncedLyrics": "near", "duration": 225}]
        self.assertEqual(pick_search_result(results, 222)["syncedLyrics"], "near")
        self.assertEqual(pick_search_result(results, None)["plainLyrics"], "far")
        self.assertEqual(pick_search_result(results, 10)["plainLyrics"], "far")
        self.assertIsNone(pick_search_result([{"plainLyrics": ""}], 10))

    def test_no_artist_skips_lookup(self) -> None:
        http = FakeHttp({})
        self.assertIsNone(LrclibClient(http).lookup(Track(1, "T", [])))
        self.assertEqual(http.calls, [])


class FakeYTM:
    def __init__(self, lyrics: dict[str, Any] | None = None, fail: bool = False) -> None:
        self.lyrics, self.fail = lyrics, fail

    def get_watch_playlist(self, videoId: str) -> dict[str, Any]:
        if self.fail:
            raise RuntimeError("video unavailable")
        return {"lyrics": "MPLYt_x" if self.lyrics else None}

    def get_lyrics(self, browse_id: str, timestamps: bool = False) -> dict[str, Any] | None:
        return self.lyrics

    def get_library_playlists(self, limit: int = 100) -> list[dict[str, Any]]:
        return [{"playlistId": "LM", "title": "Liked"}, {"playlistId": "PL1", "title": "Road", "count": "12"}]

    def get_liked_songs(self, limit: Any = None) -> dict[str, Any]:
        return {"tracks": [{"title": "Liked one", "artists": [{"name": "A"}], "videoId": "v"}]}


class PipelineTests(unittest.TestCase):
    def test_sources_put_liked_first_without_duplicating_it(self) -> None:
        sources = YTMClient(api=FakeYTM()).list_sources()
        self.assertEqual([s["id"] for s in sources], [LIKED_SONGS, "PL1"])
        self.assertEqual(YTMClient(api=FakeYTM()).fetch_tracks(LIKED_SONGS)[0].title, "Liked one")

    def test_ytmusic_primary(self) -> None:
        track = Track(1, "T", ["A"], videoId="v")
        ytm = YTMClient(api=FakeYTM({"lyrics": "words", "source": "Source: LyricFind"}))
        lrclib = mock.Mock()
        cli.fill_lyrics(track, ytm, lrclib, timestamps=False)
        self.assertEqual((track.lyrics, track.lyrics_source, track.lyrics_provider), ("words", "ytmusic", "LyricFind"))
        lrclib.lookup.assert_not_called()

    def test_ytmusic_timestamps(self) -> None:
        line = mock.Mock(text="hi", start_time=12340)
        ytm = YTMClient(api=FakeYTM({"lyrics": [line], "hasTimestamps": True, "source": None}))
        track = Track(1, "T", ["A"], videoId="v")
        cli.fill_lyrics(track, ytm, None, timestamps=True)
        self.assertEqual((track.lyrics, track.synced_lyrics), ("hi", "[00:12.34] hi"))
        self.assertEqual(to_lrc_line(61005, "x"), "[01:01.00] x")

    def test_failure_falls_back_to_lrclib_and_never_raises(self) -> None:
        track = Track(1, "T", ["A"], videoId="v", duration_seconds=100)
        http = FakeHttp({"get": [Response(200, {"plainLyrics": "lr", "syncedLyrics": "[00:00.00] lr"})]})
        with redirect_stdout(io.StringIO()), mock.patch("sys.stderr", io.StringIO()):
            cli.fill_lyrics(track, YTMClient(api=FakeYTM(fail=True)), LrclibClient(http), timestamps=False)
        self.assertEqual((track.lyrics, track.synced_lyrics, track.lyrics_source), ("lr", None, "lrclib"))

        broken = mock.Mock()
        broken.lookup.side_effect = RuntimeError("offline")
        lost = Track(2, "U", ["A"])
        with mock.patch("sys.stderr", io.StringIO()):
            cli.fill_lyrics(lost, None, broken, timestamps=False)
        self.assertEqual(lost.status, "unavailable")

    def test_progress_lines_and_pacing(self) -> None:
        tracks = sample_tracks()
        sleeps: list[float] = []
        out = io.StringIO()
        with redirect_stdout(out):
            cli.run_lyrics(tracks, None, None, False, pacing=0.4, sleep=sleeps.append)
        self.assertEqual(sleeps, [0.4, 0.4])
        self.assertIn("[2/3] Interlude — Artist A [instrumental]", out.getvalue())
        self.assertIn("[3/3] Lost Track — Unknown artist [unavailable]", out.getvalue())

    def test_missing_auth_exits_cleanly(self) -> None:
        out = io.StringIO()
        with mock.patch.object(cli, "auth_file_exists", return_value=False), redirect_stdout(out):
            self.assertEqual(cli.main(), 1)
        self.assertIn("ytmusicapi browser", out.getvalue())


class ExportTests(unittest.TestCase):
    def test_json_shape(self) -> None:
        data = build_json("Road Trip", sample_tracks(), STAMP)
        self.assertEqual((data["playlist"], data["track_count"]), ("Road Trip", 3))
        first = data["tracks"][0]
        for key in ("index", "title", "artists", "album", "duration", "duration_seconds", "videoId", "url",
                    "is_instrumental", "lyrics", "synced_lyrics", "lyrics_source", "annotations"):
            self.assertIn(key, first)
        self.assertEqual(data["tracks"][2]["lyrics_source"], None)

    def test_markdown(self) -> None:
        md = build_markdown("Road Trip", sample_tracks(), STAMP)
        self.assertIn("## 1. Song One — Artist A, Artist B", md)
        self.assertIn("⏱ 3:42 · 💿 Album · [▶ YouTube Music](https://music.youtube.com/watch?v=abc123) · `ytmusic · Musixmatch`", md)
        self.assertIn("line one  \n\nline two  ", md)
        self.assertIn("*Instrumental track.*", md)
        self.assertIn("## 3. Lost Track — Unknown artist", md)
        self.assertIn("*Lyrics unavailable.*", md)
        self.assertEqual(md.count("### Notes & Annotations\n\n- \n"), 3)
        self.assertEqual(md.count("\n---\n"), 4)

    def test_collection_shape(self) -> None:
        envelope = build_collection("Road Trip", sample_tracks(), STAMP)
        self.assertEqual((envelope["woodles"], envelope["schemaVersion"]), ("woodles-persistence", 1))
        collection = envelope["data"]["collections"][0]
        fields = {f["id"]: f for f in collection["fields"]}
        self.assertEqual([f["name"] for f in collection["fields"] if f["primary"]], ["Title"])
        options = {o["id"] for o in fields["field-lyrics-source"]["config"]["options"]}
        for record in collection["records"]:
            self.assertTrue(set(record["values"]) <= set(fields))
            self.assertIn(record["values"]["field-lyrics-source"], options)
        self.assertEqual([r["values"]["field-lyrics-source"] for r in collection["records"]], ["opt-ytmusic", "opt-instrumental", "opt-none"])
        self.assertTrue(all(72 <= w <= 640 for w in collection["views"]["table"]["columnWidths"].values()))

    def test_fixture_is_current(self) -> None:
        """The fixture Data's vitest suite imports must match what this exporter writes."""
        expected = build_collection("Road Trip", sample_tracks(), STAMP)
        self.assertEqual(json.loads(FIXTURE.read_text(encoding="utf-8")), expected,
                         "regenerate with: python -m tests.test_exporter --write-fixture")

    def test_write_exports(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            paths = write_exports('Road: "Trip"', sample_tracks(), Path(tmp), STAMP)
            self.assertEqual(paths["json"].name, "Road_ _Trip_.json")
            self.assertEqual(paths["collection"].name, "Road_ _Trip_.collection.json")
            self.assertTrue(all(p.is_file() for p in paths.values()))
            self.assertEqual(json.loads(paths["json"].read_text(encoding="utf-8"))["playlist"], 'Road: "Trip"')


if __name__ == "__main__":
    import sys

    if "--write-fixture" in sys.argv:
        FIXTURE.parent.mkdir(exist_ok=True)
        FIXTURE.write_text(json.dumps(build_collection("Road Trip", sample_tracks(), STAMP), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {FIXTURE}")
    else:
        unittest.main()
