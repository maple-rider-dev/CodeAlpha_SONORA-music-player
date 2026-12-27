# SONORA

**Your music. Your space. Your experience.**

SONORA is a local-first music player that runs entirely in the browser. You import your own files, and it reads their tags and artwork, keeps them in IndexedDB, and gives you a full player around them: playlists, queue, search, a waveform seek bar and a live visualizer. Nothing is uploaded, and there is no account, backend or framework.

Built with HTML, CSS and vanilla JavaScript. **Zero runtime dependencies and no build step.**

![SONORA home screen with a song playing](docs/screenshots/home.png)

## Try it

You need any static file server, because browsers do not load JavaScript modules from `file://`.

```bash
npm start                      # Node 18+, no install needed
# or
python -m http.server 4173
```

Open <http://localhost:4173>. Four short demo albums are ready to play, so you can look around before importing anything.

## Screenshots

| Now Playing | Library |
| --- | --- |
| ![Now Playing](docs/screenshots/now-playing.png) | ![Library](docs/screenshots/library.png) |
| **Playlist** | **Import** |
| ![Playlist](docs/screenshots/playlist.png) | ![Import](docs/screenshots/import.png) |
| **Discover** | **Daylight theme** |
| ![Discover](docs/screenshots/discover.png) | ![Daylight theme](docs/screenshots/daylight.png) |

<p>
  <img src="docs/screenshots/tablet.png" width="52%" alt="Album page on a tablet">
  <img src="docs/screenshots/mobile-home.png" width="15%" alt="Home on a phone">
  <img src="docs/screenshots/mobile-library.png" width="15%" alt="Library on a phone">
  <img src="docs/screenshots/mobile-now-playing.png" width="15%" alt="Now Playing on a phone">
</p>

## Worth a look in the code

- **Tag parsers written from the specifications** ([js/metadata.js](js/metadata.js)). ID3v1, ID3v2.2 to 2.4, Vorbis comments, FLAC pictures, MP4 atoms and RIFF INFO. Only the byte ranges that hold tags are read, so file size barely affects memory use.
- **A waveform made from the real audio** ([js/waveform.js](js/waveform.js)). Each song is decoded once at 8 kHz, reduced to 200 peaks and cached.
- **A playback engine without race conditions** ([js/audio-engine.js](js/audio-engine.js)). One `<audio>` element and a token per load, so skipping quickly can never leave two songs fighting.
- **Demo music synthesised in the browser** ([js/demo.js](js/demo.js)). Twelve original pieces rendered with `OfflineAudioContext`, bar by bar. Rendering per bar cut the wait on my machine from about 13 seconds to about 2.
- **Playlists that heal themselves** ([js/playlist.js](js/playlist.js)). Entries keep a description of their song, so a missing file shows as unavailable and reconnects when you import it again.

## Motion

The motion layer lives in [css/motion.css](css/motion.css) and is pure progressive enhancement. Browsers without a feature, and people who prefer reduced motion, get the same interface standing still.

- **View transitions.** An album cover grows from its card into the page header, and the dock artwork expands into Now Playing. A new theme spreads from the option you clicked.
- **A record in every sleeve.** On album pages a CSS vinyl slides out and spins while the album plays, driven by `:has()`.
- **Sound-reactive glow.** The visualizer passes the bass level to CSS, which lights the space behind the artwork.
- **Scroll-driven animation.** Hero parallax, rising sections, and shelves that fade only at edges with more to show.
- **Pointer light.** Covers tilt in 3D under a moving highlight.
- **Anchor positioning.** One highlight glides between sidebar links.

## Features

**Playback.** Play, pause, next, previous, seek, volume, mute, shuffle, repeat all, repeat one, and optional autoplay. The queue can be reordered, trimmed, cleared or saved as a playlist, and it is restored after a reload. Media keys and lock-screen controls work through the Media Session API. Starting playback in one tab pauses the others.

**Import.** Files, whole folders, and drag-and-drop, with progress, cancel and a clear report. Embedded titles, artists, albums and artwork are used when present. Otherwise the title comes from the filename and a cover is generated. Exact duplicates are skipped even if renamed. Likely duplicates (same title, artist and length) are held back until you decide.

**Library.** Songs, albums, artists, favorites, recently added and recently played. Live search, five sort orders, list and grid layouts, and editable details.

**Playlists.** Create, rename, delete, add, remove, reorder by dragging or with the keyboard, shuffle, export and import.

**Discover.** An album of the day, genres and rule-based mixes such as "Never played". All of it is worked out from your own library, and demo content is labelled as such.

**Settings.** Three themes, default volume, playback preferences, storage usage, backup and restore, and clearing the library with confirmation.

### Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `Space` | Play or pause | `N` / `P` | Next / previous song |
| `←` / `→` | Seek 5 seconds | `M` | Mute |
| `↑` / `↓` | Volume | `F` | Favorite |
| `/` | Search | `Esc` | Close the open panel |

Shortcuts pause while you type or while a dialog or menu is open.

## Import and export

| You export | You get | Audio included? |
| --- | --- | --- |
| A song | The original file, byte for byte, with its original name | Yes |
| Playlist as JSON | Name, order and song details, for use in SONORA | No |
| Playlist as M3U | A UTF-8 `.m3u8` list of filenames | No |
| Playlist as a folder | The audio files plus a matching M3U (Chromium browsers) | Yes |
| Library backup | Song details, favorites, play counts and playlists as JSON | No |

**About M3U.** Browsers never reveal where a file sits on disk, so the export lists plain filenames. Keep the `.m3u8` file in the same folder as the songs and other players will find them. "Folder with audio files" sets that up for you.

**Importing playlists.** SONORA reads its own JSON exports and M3U/M3U8 files. Songs are matched by content fingerprint, then by title, artist and length. Anything not found is marked unavailable.

**Restoring a backup.** Restored songs have no audio at first. Import the original files and they reconnect with their favorites and play counts.

## Architecture

```text
index.html            App shell and landmarks
css/
  style.css           Design tokens, themes, base, layout
  components.css      Reusable components (container queries)
  player.css          Dock, queue, Now Playing
  responsive.css      Shell breakpoints, reduced motion
  motion.css          View transitions, scroll-driven and pointer effects
js/
  app.js              Startup and wiring between modules
  audio-engine.js     Playback and queue: the only source of player state
  library.js          Tracks, grouping, search, matching
  playlist.js         Playlists and reconnecting missing songs
  storage.js          IndexedDB transactions, preferences, quota
  metadata.js         Tag parsers
  file-import.js      Import pipeline, duplicates, restore
  file-export.js      Downloads and folder export
  interchange.js      JSON and M3U formats (pure functions)
  artwork.js          Covers: extraction, generation, lazy loading, colour
  waveform.js         Peak analysis and the seek bar
  visualizer.js       Canvas spectrum
  demo.js  mixes.js   Demo synthesis, rule-based mixes
  router.js  views/   Hash router and pages
  transitions.js      View Transitions wrapper
  pointer-light.js    Pointer position for covers and cards
  player-ui.js        Everything on screen that mirrors the engine
  actions.js          User intents, via one delegated listener
  components.js  ui.js  shortcuts.js  media-session.js  utils.js
tests/                Unit tests, browser tests and tagged audio fixtures
```

Data flows one way. Markup declares `data-action="..."`, a handler in `actions.js` calls a store or the engine, those emit events, and the interface re-reads their state.

Audio is stored apart from song details, so opening a large library never touches audio data. Songs are read one at a time, when played. Long lists render in chunks, artwork loads as it scrolls into view, and object URLs are revoked when no longer needed.

## Tests

```bash
npm install                             # Playwright, the only dev dependency
npx playwright install firefox webkit   # Chrome itself must be installed
npm test
```

There are 10 unit tests for the parsers and file formats, and 55 browser test runs that use real audio files, real playback and real downloads. They cover importing seven formats, damaged files, duplicates, storage limits, persistence, every player control, playlist and backup round trips, and layout at six screen sizes. Every browser test also fails if the page logs an error.

## Browser support

| Browser | Status |
| --- | --- |
| Chrome, Edge | Full support. Chrome runs the whole test suite; Edge passed a shorter import and playback check |
| Firefox | Core flow is tested. No folder export or "ask where to save", so normal downloads are used |
| Safari | **Playback not tested.** Only layout was checked, in a WebKit build that lacks the media features needed. The first song may need a second press on play |

Which formats play depends on the browser. The Import page shows what yours reports.

## Known limitations

- **Storage belongs to the browser.** Clearing site data deletes the library, and a browser may evict it if the disk is nearly full. SONORA asks for persistent storage, but the browser decides. Keep your original files.
- Imported songs are copied, so they take up disk space a second time.
- Protected (DRM) files cannot be played.
- Editing details changes SONORA's library, not the tags inside the file.
- There is no gapless playback or crossfade.
- Files over 80 MB or 20 minutes get a plain seek bar instead of a waveform.
- iOS does not let web pages change the volume; use the device buttons there.

## Ideas for later

- Offline installation as a PWA
- Equaliser, crossfade and gapless playback
- Selecting several songs at once
- Backups that include audio
- Synced lyrics from embedded tags

## Privacy

SONORA makes no third-party requests. Fonts and icons are served from this repository. It can only read files you pick or drop, and it cannot see the rest of your device.

## Credits

Typeface: [Mona Sans](https://github.com/github/mona-sans) (OFL). Icons: [Lucide](https://lucide.dev) (ISC). Demo music, demo covers and placeholder art were made for this project.

Code released under the [MIT License](LICENSE).
