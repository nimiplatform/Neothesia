# Neothesia — Falling-Notes Piano Practice Studio

Neothesia is a local-first falling-notes MIDI piano visualizer and practice studio built as a clean TypeScript, HTML5 Canvas, and Web Audio implementation of the open-source Neothesia MIDI piano practice workflow (rather than a compiled Rust/wgpu port of the upstream desktop binary). Load standard `.mid` piano pieces (including multi-tempo maps and CC 64 sustain pedal events) or play the built-in repertoire on a 60fps neon waterfall above a full 88-key concert grand piano (`A0`–`C8`, with optional compact 61-key view) using Web Audio hardware-clock lookahead synthesis, live chord detection, hand isolation, Wait-for-Note practice mode, A–B measure looping, and an optional on-demand **AI Piano Etude & Fingering Coach** powered by Nimi Runtime.

## First Steps

1. **Start playing immediately with zero sign-in** — Neothesia opens directly into its dark concert stage preloaded with 4 curated polyphonic pieces (*Bach Prelude in C Major BWV 846*, *Chopin Nocturne Op. 9 No. 2 Excerpt*, *Gymnopédie No. 1*, and *Jazz II–V–I Voicing Etude*). Press **Play** (or the `Space` key) to watch luminous cyan right-hand and coral-magenta left-hand notes cascade onto the 88-key keyboard with polyphonic Web Audio piano sound and damper-pedal sustain.
2. **Play along on screen, computer keyboard, or USB MIDI** — Click or tap piano keys directly, press computer keyboard keys (`A W S E D F T G Y H U J K` with `Z`/`X` octave shift), or connect a browser-supported Web MIDI keyboard. The live chord readout identifies notes, intervals, and chords in real time.
3. **Practice tricky passages cleanly** — Scale tempo from `40%` to `125%`, isolate **Both**, **Right Hand**, or **Left Hand**, toggle **Wait-for-Note** mode so the playhead pauses until you strike each incoming chord, or set an **A–B Measure Loop** to drill specific bars. Completed practice runs are logged locally with accuracy statistics.
4. **Import and export real `.mid` files** — Drag and drop Standard MIDI Files (`.mid`, SMF Format 0 or Format 1) onto the library panel or click **Import .mid** to practice your own sheet music. Export any built-in piece, imported song, or AI-composed etude back to a standard `.mid` file or JSON library backup at any time.

## On-Demand AI Piano Etude & Fingering Coach (Nimi Runtime)

Click **AI Coach** in the top toolbar whenever you want a custom practice etude composed on demand through your connected Nimi Runtime:

- **Goal-Driven Etude Composition** — Describe a technical focus (for example, a C-minor neo-classical arpeggio etude at 92 BPM with left-hand bass octaves, or use the built-in sample goal) to generate structured two-hand MIDI notes and practical fingering tips via the `piano_coach` text model slot.
- **One-Click Waterfall Loading** — Preview the composed etude's tempo, key, hand distribution, and fingering tips, then click **Load Etude into Waterfall** to add it to your song library and practice it immediately on the piano roll.
- **Model Selection Inside the Drawer** — Switch or configure models for `piano_coach` directly inside the AI Coach drawer. If Nimi is disconnected or unconfigured, clicking **Compose Etude** opens Nimi Center for setup while keeping all your local songs, imported MIDIs, and practice logs intact.

## Cross-App Song Library Integration

When connected to Nimi Runtime, Neothesia passively exposes the local integration `io.github.nimiplatform.neothesia.songs.v1` with two operations:

- `songs.list` — Lists songs currently stored in your Neothesia library with optional source (`builtin`, `midi`, `ai`), search query, and limit filters.
- `songs.add_etude` — Validates and adds a structured playable piano etude (title, BPM, key signature, fingering tips, and MIDI notes) directly into your local Neothesia library.

## Data Storage & Privacy

- All songs, imported `.mid` pieces, AI-composed etudes, practice preferences, and session accuracy logs are stored locally in your browser (`localStorage`) or exported on demand as `.mid` / `.json` files.
- Neothesia makes zero direct external network requests and collects zero telemetry.
- When you invoke the optional AI Piano Coach, only your practice prompt and active song summary are sent to your configured Nimi Runtime model slot (`piano_coach`).

## Limitations

- This Nimi App is a clean TypeScript, HTML5 Canvas, and Web Audio implementation of Neothesia's falling-notes MIDI practice workflow; it does not embed or compile the upstream Rust/wgpu desktop renderer.
- Audio synthesis uses a lightweight built-in Web Audio polyphonic piano engine rather than multi-gigabyte SF2 soundfonts.
- Hardware MIDI input relies on the browser Web MIDI API and is only available in browsers/hosts that grant MIDI device access; mouse/touch and computer-keyboard input work everywhere.
- Clearing browser site storage removes locally imported MIDIs, AI etudes, and practice logs unless you have exported `.mid` files or a JSON library backup.

## Help & Upstream Project

- [Nimi fork](https://github.com/nimiplatform/Neothesia) · [Report an issue](https://github.com/nimiplatform/nimi/issues)
- Upstream Neothesia project (GPL-3.0 License): https://github.com/PolyMeilex/Neothesia
- Upstream Neothesia releases & documentation: https://github.com/PolyMeilex/Neothesia/releases
