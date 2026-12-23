import { useRef, useState } from 'react';
import {
  Download,
  FileJson,
  History,
  Lightbulb,
  Music2,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { NeothesiaStrings } from '@/core/i18n';
import type { PianoSong, PracticeSessionLog } from '@/core/types';

export interface SongLibrarySidebarProps {
  readonly songs: readonly PianoSong[];
  readonly activeSong: PianoSong;
  readonly practiceLogs: readonly PracticeSessionLog[];
  readonly strings: NeothesiaStrings;
  readonly importError: string | null;
  readonly onSelectSong: (songId: string) => void;
  readonly onImportMidiFile: (file: File) => void;
  readonly onExportMidi: (song: PianoSong) => void;
  readonly onExportLibraryJson: () => void;
  readonly onDeleteSong: (songId: string) => void;
}

export function SongLibrarySidebar({
  songs,
  activeSong,
  practiceLogs,
  strings,
  importError,
  onSelectSong,
  onImportMidiFile,
  onExportMidi,
  onExportLibraryJson,
  onDeleteSong,
}: SongLibrarySidebarProps) {
  const [query, setQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredSongs = normalizedQuery
    ? songs.filter((s) =>
        `${s.title} ${s.composer} ${s.keySignature}`.toLowerCase().includes(normalizedQuery),
      )
    : songs;

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) {
      onImportMidiFile(file);
    }
  };

  return (
    <aside
      className="w-[276px] shrink-0 flex flex-col border-r overflow-hidden"
      style={{
        backgroundColor: 'var(--neo-surface)',
        borderColor: 'var(--neo-border)',
      }}
    >
      {/* Library header & Import/Export actions */}
      <div
        className="px-3 py-2.5 border-b flex flex-col gap-2"
        style={{ borderColor: 'var(--neo-border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-xs uppercase tracking-wider">
            <Music2 className="w-3.5 h-3.5 text-sky-400" />
            <span>{strings.library}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border cursor-pointer transition-colors hover:border-sky-400"
              style={{
                backgroundColor: 'var(--neo-surface-muted)',
                borderColor: 'var(--neo-border-strong)',
              }}
            >
              <Upload className="w-3 h-3 text-sky-400" />
              {strings.importMidi}
            </button>
            <button
              type="button"
              title={strings.exportJson}
              onClick={onExportLibraryJson}
              className="inline-flex items-center justify-center p-1.5 rounded-md border cursor-pointer transition-colors hover:border-sky-400"
              style={{
                backgroundColor: 'var(--neo-surface-muted)',
                borderColor: 'var(--neo-border-strong)',
              }}
            >
              <FileJson className="w-3.5 h-3.5 text-fuchsia-400" />
            </button>
          </div>
          <input
            ref={fileInputRef}
            data-testid="neo-midi-file-input"
            type="file"
            accept=".mid,.midi,.json,audio/midi,audio/x-midi,application/json"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {/* Drag & drop .mid zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`rounded-lg border border-dashed px-2.5 py-2 text-[11px] text-center transition-colors ${
            isDragging
              ? 'border-sky-400 bg-sky-500/10 text-sky-300'
              : 'border-[var(--neo-border-strong)] text-[var(--neo-text-muted)]'
          }`}
        >
          {strings.dropMidiHint}
        </div>

        {importError && (
          <div className="text-[11px] px-2 py-1.5 rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-400">
            {importError}
          </div>
        )}

        {/* Search input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--neo-text-subtle)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={strings.searchSongs}
            className="neo-input w-full pl-8 pr-2.5 py-1.5 text-xs"
          />
        </div>
      </div>

      {/* Song list */}
      <div className="flex-1 overflow-y-auto neo-scrollbar p-2 space-y-1.5">
        {filteredSongs.map((song) => {
          const isActive = song.id === activeSong.id;
          const sourceBadge =
            song.source === 'ai'
              ? strings.sourceAi
              : song.source === 'midi'
                ? strings.sourceMidi
                : strings.sourceBuiltin;

          return (
            <div
              key={song.id}
              onClick={() => onSelectSong(song.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectSong(song.id);
                }
              }}
              className={`group rounded-lg p-2.5 border cursor-pointer transition-all ${
                isActive
                  ? 'border-sky-400/80 bg-sky-500/10 shadow-[0_0_0_1px_rgba(56,189,248,0.25)]'
                  : 'border-transparent hover:border-[var(--neo-border-strong)] hover:bg-[var(--neo-surface-hover)]'
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{song.title}</div>
                  <div className="text-[11px] text-[var(--neo-text-muted)] truncate">
                    {song.composer}
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title={strings.exportMidi}
                    onClick={(e) => {
                      e.stopPropagation();
                      onExportMidi(song);
                    }}
                    className="p-1 rounded opacity-70 hover:opacity-100 hover:bg-sky-500/15 text-sky-400 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                  {song.source !== 'builtin' && (
                    <button
                      type="button"
                      title="Delete song"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSong(song.id);
                      }}
                      className="p-1 rounded opacity-70 hover:opacity-100 hover:bg-rose-500/15 text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-1.5 flex items-center flex-wrap gap-1.5 text-[10px] neo-mono">
                <span
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-semibold ${
                    song.source === 'ai'
                      ? 'bg-fuchsia-500/15 text-fuchsia-400'
                      : song.source === 'midi'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-sky-500/15 text-sky-400'
                  }`}
                >
                  {song.source === 'ai' && <Sparkles className="w-2.5 h-2.5" />}
                  {sourceBadge}
                </span>
                <span className="text-[var(--neo-text-subtle)]">{song.bpm} BPM</span>
                <span className="text-[var(--neo-text-subtle)]">{song.keySignature}</span>
                <span className="text-[var(--neo-text-subtle)]">
                  {song.notes.length} {strings.notesUnit}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Active song fingering tips */}
      {activeSong.fingeringTips && activeSong.fingeringTips.length > 0 && (
        <div
          className="px-3 py-2.5 border-t max-h-[155px] overflow-y-auto neo-scrollbar"
          style={{
            backgroundColor: 'var(--neo-surface-muted)',
            borderColor: 'var(--neo-border)',
          }}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider mb-1.5 text-amber-400">
            <Lightbulb className="w-3.5 h-3.5" />
            <span>{strings.fingeringTips}</span>
          </div>
          <ul className="space-y-1 text-[11px] text-[var(--neo-text-muted)] list-disc pl-4">
            {activeSong.fingeringTips.map((tip, idx) => (
              <li key={idx} className="leading-snug">
                {tip}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Practice session accuracy log */}
      <div
        className="px-3 py-2.5 border-t max-h-[135px] overflow-y-auto neo-scrollbar"
        style={{
          backgroundColor: 'var(--neo-surface-muted)',
          borderColor: 'var(--neo-border)',
        }}
      >
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider mb-1.5">
          <span className="inline-flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-sky-400" />
            {strings.practiceLog}
          </span>
          <span className="text-[10px] neo-mono text-[var(--neo-text-subtle)]">
            {practiceLogs.length}
          </span>
        </div>

        {practiceLogs.length === 0 ? (
          <p className="text-[11px] text-[var(--neo-text-subtle)] leading-snug m-0">
            {strings.noPracticeLogs}
          </p>
        ) : (
          <div className="space-y-1">
            {practiceLogs.slice(0, 5).map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded border"
                style={{
                  backgroundColor: 'var(--neo-surface)',
                  borderColor: 'var(--neo-border)',
                }}
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">{log.songTitle}</div>
                  <div className="text-[10px] text-[var(--neo-text-subtle)] neo-mono">
                    {log.tempoPercent}% · {log.handMode}
                    {log.waitMode ? ' · Wait' : ''}
                  </div>
                </div>
                <span className="text-xs font-bold neo-mono text-emerald-400 shrink-0">
                  {log.accuracyPercent}%
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
