# Release Notes — Neothesia 0.1.0

- Delivered Neothesia for Nimi (`managed-web` + `web`) as a clean TypeScript, HTML5 Canvas, and Web Audio implementation of Neothesia's falling-notes MIDI piano practice workflow (GPL-3.0-or-later; does not compile or embed the upstream Rust/wgpu renderer).
- Added real Standard MIDI File (`.mid`, SMF Format 0 & 1) multi-tempo map parsing and Format 1 export, CC 64 sustain pedal handling, full 88-key (`A0`–`C8`) and compact 61-key playable keyboard views, AudioContext hardware-clock lookahead synthesis, Wait-for-Note practice mode, A–B measure looping, live chord detection, and Web MIDI API keyboard support.
- Adopted Nimi App Shell 0.28.0, SDK 0.27.1, and App Tools 0.18.1 with canonical session snapshot lifecycle (`snapshot.revoked` / `snapshot.view`), on-demand AI Piano Etude & Fingering Coach (`piano_coach`), and passive `io.github.nimiplatform.neothesia.songs.v1` song library integration.
