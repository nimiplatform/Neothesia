> **Independent Nimi adaptation** of [PolyMeilex/Neothesia](https://github.com/PolyMeilex/Neothesia)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Neothesia (Nimi Local-First Edition)

Local-first falling-notes MIDI piano practice studio for Nimi v2 (`managed-web` + `web`), built as a clean TypeScript, HTML5 Canvas, and Web Audio implementation of the [PolyMeilex/Neothesia](https://github.com/PolyMeilex/Neothesia) falling-notes MIDI practice workflow (GPL-3.0, upstream reference commit `75f277a`; does not compile or bundle the upstream Rust/wgpu engine).

## Features

- **Real Binary Standard MIDI File (`.mid`, SMF Format 0 & 1)** multi-tempo parser (with CC 64 sustain pedal support) and Format 1 serializer (`src/core/midi.ts`).
- **60fps HTML5 Canvas Piano Roll Waterfall** (`#0d0f17` concert stage, luminous cyan right-hand / coral-magenta left-hand bars, octave/measure gridlines, hit ripples, note labels).
- **Playable 88-Key Concert Grand Piano (`A0`–`C8`, with optional compact 61-key view)** featuring mouse/touch input, computer keyboard mapping (`A W S E D F T G Y H U J K`, `Z`/`X` octave shift), optional Web MIDI API device listener, AudioContext lookahead scheduler, and polyphonic Web Audio piano synthesizer (`src/core/synth.ts`).
- **4 Curated Polyphonic Built-in Pieces**: *Bach Prelude in C Major BWV 846*, *Chopin Nocturne Op. 9 No. 2 Excerpt*, *Gymnopédie No. 1*, and *Jazz II–V–I Voicing Etude*.
- **Practice Tools**: Tempo scaling (`40% – 125%`), Hand Isolation (`Both | Right Hand | Left Hand`), Wait-for-Note Practice Mode, A–B Measure Loop, live deterministic chord detector, local accuracy log, and `.mid` / JSON export.
- **Non-Intrusive Nimi v2 Integration**: On-demand AI Piano Etude & Fingering Coach (`piano_coach` slot) and passive `io.github.nimiplatform.neothesia.songs.v1` integration provider (`songs.list`, `songs.add_etude`).

## Development

```bash
pnpm install
pnpm exec nimi-app sync
pnpm run dev:web
pnpm test
pnpm run build && pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```

## License

Preserves upstream GNU General Public License v3.0 — see [LICENSE](./LICENSE).
