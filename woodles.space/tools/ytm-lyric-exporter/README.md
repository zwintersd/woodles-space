# ytm lyric exporter

a local CLI that reads a YouTube Music playlist (or Liked Songs), looks up
lyrics — YouTube Music first, [LRCLIB](https://lrclib.net) when it has none —
and writes three files to `exports/`:

- `<playlist>.md` — one section per track, lyrics, and an empty
  *Notes & Annotations* bullet to write under.
- `<playlist>.json` — the same data, structured.
- `<playlist>.collection.json` — a Collection for woodles.space: open any
  Collection in `/data` or HomeSuite, **⇧ Import**, pick the file. one row per
  track (title, artists, album, duration, lyrics source, link, lyrics, synced
  lyrics, Notes), frozen on Title, Notes empty. it's a copy, not a connection —
  re-exporting makes a new Collection rather than refreshing the old one.

runs on your machine only: it needs your YouTube Music session, which never
leaves this folder.

## setup

python 3.10+.

```bash
cd tools/ytm-lyric-exporter
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

## auth (once)

[ytmusicapi](https://ytmusicapi.readthedocs.io) authenticates with the
headers your browser already sends — no Google Cloud project.

1. sign in at https://music.youtube.com in a desktop browser.
2. DevTools (F12) → Network, filter `browse`, click around until a `POST
   /browse` request shows.
3. copy its request headers (Chrome: right-click → Copy → Copy request
   headers; Firefox: Copy Value → Copy Request Headers).
4. in this folder: `ytmusicapi browser`, paste, Enter, then Ctrl-D (Windows:
   Ctrl-Z, Enter).

that writes `browser.json` here. it holds your session cookie — gitignored,
never commit or share it. if a run later says it can't reach YouTube Music,
the session expired: do it again.

## run

```bash
python -m src.main
```

pick a number (`0` is Liked Songs), answer whether to fetch lyrics and whether
to keep synced (`[mm:ss.xx]` LRC) lyrics when there are any. each track prints
as it goes:

```
[12/45] Song Title — Artist [ytmusic | lrclib | instrumental | unavailable]
```

a track that fails to look up is marked `unavailable` and the export goes on.
lookups are paced ~0.4s apart.

## lyrics lookup

1. YouTube Music: `get_watch_playlist` → `get_lyrics`. the provider it names
   (Musixmatch, LyricFind…) is kept as `lyrics_provider`.
2. LRCLIB `/api/get` — exact title, primary artist, album, duration.
3. LRCLIB `/api/search` — title + artist; first result with lyrics, preferring
   one within ±5s of the track.
4. the same search with the title tidied (`(Official Audio)`, `[Explicit]`,
   `- 2011 Remaster`, `feat. …` stripped) and `- Topic` off the artist.

LRCLIB marking a track instrumental counts as found: `is_instrumental: true`.

## tests

offline — no network, no `browser.json`:

```bash
python -m unittest
```

`tests/fixtures/sample.collection.json` is checked from both sides: here, that
it equals what the exporter writes; in `apps/data`
(`src/lib/ytmExport.test.ts`), that Data's importer reads it. change the
Collection shape → `python -m tests.test_exporter --write-fixture`, then run
both suites.
