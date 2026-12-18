import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AppButton } from '../components/AppButton';
import {
  cancelLyricsTranscription,
  exportLyrics,
  getLyrics,
  getLyricsModelStatus,
  HIGH_ACCURACY_LYRICS_MODEL_ID,
  onLyricsPlayback,
  onLyricsTranscriptionProgress,
  pauseLyricsPlayback,
  playLyricsLine,
  playLyricsTimeline,
  resumeLyricsPlayback,
  saveLyrics,
  seekLyricsPlayback,
  stopLyricsPlayback,
  transcribeLyrics,
  type LyricsExportFormat,
} from '../native/Lyrics';
import { layout } from '../theme';
import type {
  LyricLine,
  LyricsDocument,
  LyricsProgress,
  Palette,
  SeparationProject,
} from '../types';
import { createLyricsExport, validateLyricLines } from '../utils/lyrics';

export function LyricsEditorScreen({
  project,
  palette,
  onBack,
  onOpenModels,
}: {
  project: SeparationProject;
  palette: Palette;
  onBack: () => void;
  onOpenModels: () => void;
}) {
  const [document, setDocument] = useState<LyricsDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [modelReady, setModelReady] = useState(false);
  const [modelId, setModelId] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState<LyricsProgress | null>(null);
  const [language, setLanguage] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [undo, setUndo] = useState<LyricsDocument[]>([]);
  const [redo, setRedo] = useState<LyricsDocument[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autosaving, setAutosaving] = useState(false);
  const [search, setSearch] = useState('');
  const [replacement, setReplacement] = useState('');
  const [speed, setSpeed] = useState(1);
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [syncMode, setSyncMode] = useState(false);
  const scrollRef = useRef<ScrollView | null>(null);
  const lineOffsets = useRef<Record<string, number>>({});
  const editRevision = useRef(0);
  const textEditId = useRef<string | null>(null);

  useEffect(() => {
    Promise.all([getLyrics(project.id), getLyricsModelStatus()])
      .then(([saved, status]) => {
        setDocument(saved);
        setModelReady(status.valid);
        setModelId(status.id);
        setLanguage(
          saved?.languageCode === 'und' ? '' : saved?.languageCode ?? '',
        );
        setSelectedId(saved?.lines[0]?.id ?? null);
      })
      .catch(error => Alert.alert('Lyrics unavailable', errorMessage(error)))
      .finally(() => setLoading(false));
    let subscription: { remove(): void } | null = null;
    let playback: { remove(): void } | null = null;
    try {
      subscription = onLyricsTranscriptionProgress(setProgress);
      playback = onLyricsPlayback(event => {
        setPositionMs(event.positionMs);
        setDurationMs(event.durationMs);
        setPlaying(event.playing);
        setPaused(event.paused);
      });
    } catch (error) {
      Alert.alert('Lyrics unavailable', errorMessage(error));
    }
    return () => {
      subscription?.remove();
      playback?.remove();
      try {
        stopLyricsPlayback();
      } catch {
        // Navigation remains available if the native module cannot be loaded.
      }
    };
  }, [project.id]);

  const activeLineId = document?.lines.find(
    line => positionMs >= line.startMs && positionMs < line.endMs,
  )?.id;

  useEffect(() => {
    if (!activeLineId || syncMode) return;
    const y = lineOffsets.current[activeLineId];
    if (y != null)
      scrollRef.current?.scrollTo({ animated: true, y: Math.max(0, y - 180) });
  }, [activeLineId, syncMode]);

  const snapshot = (value: LyricsDocument) =>
    JSON.parse(JSON.stringify(value)) as LyricsDocument;

  const remember = () => {
    if (!document) return;
    setUndo(history => [...history.slice(-29), snapshot(document)]);
    setRedo([]);
  };

  const replaceDocument = (next: LyricsDocument, withHistory = true) => {
    if (withHistory) remember();
    editRevision.current += 1;
    setDocument(next);
    setDirty(true);
  };

  const updateLine = (id: string, update: Partial<LyricLine>) => {
    if (!document) return;
    editRevision.current += 1;
    setDocument({
      ...document,
      lines: document.lines.map(line =>
        line.id === id ? { ...line, ...update } : line,
      ),
    });
    setDirty(true);
  };

  const beginTextEdit = (id: string) => {
    if (textEditId.current === id) return;
    remember();
    textEditId.current = id;
  };

  const runGenerate = async () => {
    if (!modelReady) {
      onOpenModels();
      return;
    }
    setTranscribing(true);
    setProgress(null);
    try {
      const next = await transcribeLyrics(project.id, language.trim());
      setDocument(next);
      setLanguage(next.languageCode === 'und' ? '' : next.languageCode);
      setSelectedId(next.lines[0]?.id ?? null);
      setUndo([]);
      setRedo([]);
      setDirty(false);
    } catch (error) {
      Alert.alert('Could not generate lyrics', errorMessage(error));
    } finally {
      setTranscribing(false);
    }
  };

  const generate = () => {
    if (!modelReady) {
      onOpenModels();
      return;
    }
    if (modelId !== HIGH_ACCURACY_LYRICS_MODEL_ID) {
      Alert.alert(
        'High-accuracy model not ready',
        'The installed Tiny fallback is substantially less accurate for singing. Upgrade first, or continue only if you need a quick draft.',
        [
          { text: 'Open models', onPress: onOpenModels },
          { text: 'Use fast fallback', onPress: runGenerate },
          { text: 'Cancel', style: 'cancel' },
        ],
      );
      return;
    }
    runGenerate();
  };

  const retranscribe = () => {
    Alert.alert(
      'Replace current lyrics?',
      'Transcription will replace the saved lyric lines. Export or save any corrections you want to keep first.',
      [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Retranscribe', style: 'destructive', onPress: generate },
      ],
    );
  };

  const save = async (): Promise<LyricsDocument | null> => {
    if (!document) return null;
    try {
      validateLyricLines(document.lines);
      setSaving(true);
      const next = await saveLyrics(project.id, {
        ...document,
        languageCode: language.trim() || document.languageCode || 'und',
      });
      setDocument(next);
      setDirty(false);
      return next;
    } catch (error) {
      Alert.alert('Could not save lyrics', errorMessage(error));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const runExport = async (format: LyricsExportFormat) => {
    const saved = await save();
    if (!saved) return;
    try {
      const result = await exportLyrics(
        project.id,
        format,
        createLyricsExport(saved, format),
      );
      if (result) Alert.alert('Lyrics saved', result.name);
    } catch (error) {
      Alert.alert('Could not export lyrics', errorMessage(error));
    }
  };

  const goBack = () => {
    if (!dirty) {
      onBack();
      return;
    }
    Alert.alert(
      'Discard unsaved lyric edits?',
      'Your last saved lyrics will remain.',
      [
        { text: 'Continue editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: onBack },
      ],
    );
  };

  const performUndo = () => {
    if (!document || undo.length === 0) return;
    const previous = undo[undo.length - 1];
    setUndo(undo.slice(0, -1));
    setRedo(history => [...history, snapshot(document)]);
    editRevision.current += 1;
    setDocument(previous);
    setDirty(true);
  };

  const performRedo = () => {
    if (!document || redo.length === 0) return;
    const next = redo[redo.length - 1];
    setRedo(redo.slice(0, -1));
    setUndo(history => [...history, snapshot(document)]);
    editRevision.current += 1;
    setDocument(next);
    setDirty(true);
  };

  const shiftLine = (id: string, delta: number) => {
    if (!document) return;
    const index = document.lines.findIndex(line => line.id === id);
    const line = document.lines[index];
    if (!line) return;
    const previousEnd = document.lines[index - 1]?.endMs ?? 0;
    const nextStart =
      document.lines[index + 1]?.startMs ?? Number.MAX_SAFE_INTEGER;
    const duration = line.endMs - line.startMs;
    const startMs = Math.max(
      previousEnd,
      Math.min(line.startMs + delta, nextStart - duration),
    );
    remember();
    updateLine(id, { startMs, endMs: startMs + duration });
  };

  const commitTimestamp = (
    id: string,
    field: 'startMs' | 'endMs',
    secondsValue: string,
  ) => {
    if (!document) return;
    const milliseconds = Math.round(Number(secondsValue) * 1000);
    const index = document.lines.findIndex(line => line.id === id);
    const line = document.lines[index];
    if (!line || !Number.isFinite(milliseconds)) {
      Alert.alert(
        'Invalid timestamp',
        'Enter a time in seconds, such as 12.350.',
      );
      return;
    }
    const startMs = field === 'startMs' ? milliseconds : line.startMs;
    const endMs = field === 'endMs' ? milliseconds : line.endMs;
    const previousEnd = document.lines[index - 1]?.endMs ?? 0;
    const nextStart =
      document.lines[index + 1]?.startMs ?? Number.MAX_SAFE_INTEGER;
    if (startMs < previousEnd || endMs <= startMs || endMs > nextStart) {
      Alert.alert(
        'Timestamp conflict',
        'The line must start after the previous line, end after it starts, and finish before the next line.',
      );
      return;
    }
    remember();
    updateLine(id, { startMs, endMs });
  };

  const splitLine = (id: string) => {
    if (!document) return;
    const index = document.lines.findIndex(line => line.id === id);
    const line = document.lines[index];
    if (!line || line.endMs - line.startMs < 500) return;
    const midpoint = Math.floor((line.startMs + line.endMs) / 2);
    const splitAt = closestSpace(line.text);
    const left = line.text.slice(0, splitAt).trim();
    const right = line.text.slice(splitAt).trim();
    remember();
    const lines = [...document.lines];
    lines.splice(
      index,
      1,
      { ...line, endMs: midpoint, text: left || line.text },
      {
        ...line,
        id: newLineId(),
        startMs: midpoint,
        text: right || line.text,
      },
    );
    replaceDocument({ ...document, lines }, false);
  };

  const mergeLine = (id: string, direction: -1 | 1) => {
    if (!document) return;
    const index = document.lines.findIndex(line => line.id === id);
    const otherIndex = index + direction;
    if (index < 0 || otherIndex < 0 || otherIndex >= document.lines.length)
      return;
    const firstIndex = Math.min(index, otherIndex);
    const first = document.lines[firstIndex];
    const second = document.lines[firstIndex + 1];
    const merged: LyricLine = {
      ...first,
      endMs: second.endMs,
      text: `${first.text} ${second.text}`.trim(),
      instrumental: first.instrumental && second.instrumental,
    };
    remember();
    const lines = [...document.lines];
    lines.splice(firstIndex, 2, merged);
    setSelectedId(merged.id);
    replaceDocument({ ...document, lines }, false);
  };

  const insertAfter = (id: string) => {
    if (!document) return;
    const index = document.lines.findIndex(line => line.id === id);
    const line = document.lines[index];
    if (!line) return;
    const nextStart = document.lines[index + 1]?.startMs;
    const endMs = nextStart == null ? line.endMs + 2000 : nextStart;
    if (endMs - line.endMs < 250) {
      Alert.alert(
        'No timestamp gap',
        'Move the next line later before inserting a line here.',
      );
      return;
    }
    const inserted: LyricLine = {
      id: newLineId(),
      startMs: line.endMs,
      endMs,
      text: '[New lyric line]',
      instrumental: false,
    };
    remember();
    const lines = [...document.lines];
    lines.splice(index + 1, 0, inserted);
    setSelectedId(inserted.id);
    replaceDocument({ ...document, lines }, false);
  };

  const deleteLine = (id: string) => {
    if (!document) return;
    Alert.alert(
      'Delete lyric line?',
      'This can be undone until you leave the editor.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            remember();
            const lines = document.lines.filter(line => line.id !== id);
            setSelectedId(lines[0]?.id ?? null);
            replaceDocument({ ...document, lines }, false);
          },
        },
      ],
    );
  };

  const replaceAll = () => {
    if (!document || !search) return;
    const matches = document.lines.filter(line =>
      line.text.includes(search),
    ).length;
    if (matches === 0) {
      Alert.alert('No matches', `“${search}” was not found.`);
      return;
    }
    remember();
    replaceDocument(
      {
        ...document,
        lines: document.lines.map(line => ({
          ...line,
          text: line.text.split(search).join(replacement),
        })),
      },
      false,
    );
  };

  const startTimeline = async () => {
    try {
      await playLyricsTimeline(project.id, positionMs, speed);
      setPlaying(true);
      setPaused(false);
    } catch (error) {
      Alert.alert('Could not play vocals', errorMessage(error));
    }
  };

  const toggleTimeline = () => {
    if (!playing && !paused) {
      startTimeline();
    } else if (paused) {
      resumeLyricsPlayback();
      setPaused(false);
      setPlaying(true);
    } else {
      pauseLyricsPlayback();
      setPaused(true);
      setPlaying(false);
    }
  };

  const seekTimeline = (nextPositionMs: number) => {
    const maximum = durationMs || document?.lines.at(-1)?.endMs || 0;
    const next = Math.max(0, Math.min(maximum, nextPositionMs));
    setPositionMs(next);
    seekLyricsPlayback(next);
  };

  const stopTimeline = () => {
    stopLyricsPlayback();
    setPlaying(false);
    setPaused(false);
    setPositionMs(0);
  };

  const selectLine = (line: LyricLine) => {
    setSelectedId(line.id);
    setPositionMs(line.startMs);
    seekLyricsPlayback(line.startMs);
  };

  const syncSelectedLine = () => {
    if (!document || !selectedId) return;
    const index = document.lines.findIndex(line => line.id === selectedId);
    if (index < 0) return;
    const lines = document.lines.map(line => ({ ...line }));
    const current = lines[index];
    const previous = lines[index - 1];
    const next = lines[index + 1];
    const minimum = previous ? previous.startMs + 200 : 0;
    const maximum = next
      ? next.startMs - 200
      : Math.max(positionMs, current.endMs);
    if (maximum < minimum) {
      Alert.alert(
        'Cannot sync here',
        'The surrounding lyric lines leave no valid timestamp range.',
      );
      return;
    }
    const startMs = Math.max(
      minimum,
      Math.min(maximum, Math.round(positionMs)),
    );
    remember();
    if (previous && previous.endMs > startMs) previous.endMs = startMs;
    current.startMs = startMs;
    current.endMs = Math.max(
      startMs + 200,
      Math.min(
        current.endMs,
        next?.startMs ?? Math.max(current.endMs, startMs + 2000),
      ),
    );
    replaceDocument({ ...document, lines }, false);
    setSelectedId(next?.id ?? current.id);
  };

  useEffect(() => {
    if (!dirty || !document || saving || transcribing) return;
    const revision = editRevision.current;
    const draft = {
      ...document,
      languageCode: language.trim() || document.languageCode || 'und',
    };
    const timer = setTimeout(() => {
      try {
        validateLyricLines(draft.lines);
      } catch {
        return;
      }
      setAutosaving(true);
      saveLyrics(project.id, draft)
        .then(() => {
          if (editRevision.current === revision) setDirty(false);
        })
        .catch(() => {
          // Keep the dirty state; explicit Save will surface the error.
        })
        .finally(() => setAutosaving(false));
    }, 1500);
    return () => clearTimeout(timer);
  }, [dirty, document, language, project.id, saving, transcribing]);

  if (loading) {
    return (
      <View
        style={[
          layout.screen,
          styles.center,
          { backgroundColor: palette.background },
        ]}
      >
        <Text style={{ color: palette.muted }}>Loading lyrics…</Text>
      </View>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      keyboardShouldPersistTaps="handled"
      style={[layout.screen, { backgroundColor: palette.background }]}
      contentContainerStyle={layout.scrollContent}
    >
      <AppButton
        label="Back to project"
        onPress={goBack}
        palette={palette}
        variant="secondary"
        style={styles.back}
      />
      <Text style={[layout.label, { color: palette.primary }]}>
        LOCAL WHISPER LYRICS
      </Text>
      <Text style={[layout.title, styles.title, { color: palette.text }]}>
        {project.name}
      </Text>
      <Text style={[layout.subtitle, { color: palette.muted }]}>
        Generated from the isolated vocal stem. Singing accuracy varies, so
        review the text and timing before export.
      </Text>

      {!document ? (
        <View
          style={[
            layout.card,
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[layout.sectionTitle, { color: palette.text }]}>
            Generate synchronized lyrics
          </Text>
          <Text style={[layout.body, { color: palette.muted }]}>
            Leave the language blank for automatic detection, or enter a Whisper
            code such as en, es, fr, de, ar, ja, or zh.
          </Text>
          <TextInput
            accessibilityLabel="Lyrics language code"
            autoCapitalize="none"
            maxLength={3}
            onChangeText={setLanguage}
            placeholder="Auto detect"
            placeholderTextColor={palette.muted}
            style={[
              styles.input,
              { backgroundColor: palette.surfaceRaised, color: palette.text },
            ]}
            value={language}
          />
          {transcribing ? (
            <View style={styles.progressArea}>
              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: palette.primarySoft },
                ]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      backgroundColor: palette.primary,
                      width: `${Math.round((progress?.progress ?? 0) * 100)}%`,
                    },
                  ]}
                />
              </View>
              <Text style={{ color: palette.muted }}>
                {progress?.phase ?? 'Loading Whisper'} ·{' '}
                {Math.round((progress?.progress ?? 0) * 100)}%
              </Text>
              <AppButton
                label="Cancel transcription"
                onPress={cancelLyricsTranscription}
                palette={palette}
                variant="secondary"
              />
            </View>
          ) : (
            <AppButton
              label={
                modelReady
                  ? modelId === HIGH_ACCURACY_LYRICS_MODEL_ID
                    ? 'Generate high-accuracy lyrics'
                    : 'Generate with fast fallback'
                  : 'Install lyrics model'
              }
              onPress={generate}
              palette={palette}
              style={styles.action}
            />
          )}
        </View>
      ) : (
        <>
          <View
            style={[
              layout.card,
              styles.panel,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[layout.sectionTitle, { color: palette.text }]}>
              Playback and synchronization
            </Text>
            <Text style={[styles.playbackClock, { color: palette.text }]}>
              {formatClock(positionMs)} /{' '}
              {formatClock(durationMs || document.lines.at(-1)?.endMs || 0)}
            </Text>
            <Timeline
              durationMs={durationMs || document.lines.at(-1)?.endMs || 0}
              onSeek={seekTimeline}
              palette={palette}
              positionMs={positionMs}
            />
            <View style={styles.buttonRow}>
              <AppButton
                label="−10s"
                onPress={() => seekTimeline(positionMs - 10_000)}
                palette={palette}
                variant="secondary"
                style={styles.flexButton}
              />
              <AppButton
                label={playing ? 'Pause' : paused ? 'Resume' : 'Play'}
                onPress={toggleTimeline}
                palette={palette}
                style={styles.flexButton}
              />
              <AppButton
                label="+10s"
                onPress={() => seekTimeline(positionMs + 10_000)}
                palette={palette}
                variant="secondary"
                style={styles.flexButton}
              />
            </View>
            <View style={styles.buttonRow}>
              <AppButton
                label={syncMode ? 'Exit sync mode' : 'Start sync mode'}
                onPress={() => setSyncMode(value => !value)}
                palette={palette}
                variant={syncMode ? 'danger' : 'secondary'}
                style={styles.flexButton}
              />
              {syncMode ? (
                <AppButton
                  label="Tap line start now"
                  onPress={syncSelectedLine}
                  palette={palette}
                  style={styles.flexButton}
                />
              ) : null}
            </View>
            {syncMode ? (
              <Text style={[styles.syncHelp, { color: palette.muted }]}>
                Select the first line, start playback, then tap “Tap line start
                now” as each line begins. Selection advances automatically.
              </Text>
            ) : null}

            <View style={styles.fieldRow}>
              <Field
                label="Title"
                value={document.title}
                palette={palette}
                onFocus={remember}
                onChange={title =>
                  replaceDocument({ ...document, title }, false)
                }
              />
              <Field
                label="Artist"
                value={document.artist}
                palette={palette}
                onFocus={remember}
                onChange={artist =>
                  replaceDocument({ ...document, artist }, false)
                }
              />
            </View>
            <Field
              label="Album"
              value={document.album}
              palette={palette}
              onFocus={remember}
              onChange={album => replaceDocument({ ...document, album }, false)}
            />
            <Text style={[styles.smallLabel, { color: palette.muted }]}>
              Detected / override language
            </Text>
            <TextInput
              autoCapitalize="none"
              maxLength={3}
              onChangeText={setLanguage}
              placeholder="und"
              placeholderTextColor={palette.muted}
              style={[
                styles.input,
                { backgroundColor: palette.surfaceRaised, color: palette.text },
              ]}
              value={language}
            />
            <Text style={[styles.detected, { color: palette.muted }]}>
              Current: {languageName(document.languageCode)} (
              {document.languageCode})
            </Text>
            <View style={styles.buttonRow}>
              <AppButton
                label="Undo"
                disabled={undo.length === 0}
                onPress={performUndo}
                palette={palette}
                variant="secondary"
                style={styles.flexButton}
              />
              <AppButton
                label="Redo"
                disabled={redo.length === 0}
                onPress={performRedo}
                palette={palette}
                variant="secondary"
                style={styles.flexButton}
              />
              <AppButton
                label={dirty ? 'Save' : 'Saved'}
                loading={saving || autosaving}
                onPress={save}
                palette={palette}
                style={styles.flexButton}
              />
            </View>
            <View style={styles.buttonRow}>
              {(['txt', 'lrc', 'srt'] as const).map(format => (
                <AppButton
                  key={format}
                  label={format.toUpperCase()}
                  onPress={() => runExport(format)}
                  palette={palette}
                  variant="secondary"
                  style={styles.flexButton}
                />
              ))}
            </View>
            <View style={styles.searchRow}>
              <TextInput
                onChangeText={setSearch}
                placeholder="Search"
                placeholderTextColor={palette.muted}
                style={[
                  styles.searchInput,
                  {
                    backgroundColor: palette.surfaceRaised,
                    color: palette.text,
                  },
                ]}
                value={search}
              />
              <TextInput
                onChangeText={setReplacement}
                placeholder="Replace"
                placeholderTextColor={palette.muted}
                style={[
                  styles.searchInput,
                  {
                    backgroundColor: palette.surfaceRaised,
                    color: palette.text,
                  },
                ]}
                value={replacement}
              />
              <AppButton
                label="Replace all"
                disabled={!search}
                onPress={replaceAll}
                palette={palette}
                variant="secondary"
                style={styles.replaceButton}
              />
            </View>
            <View style={styles.buttonRow}>
              <AppButton
                label="Retranscribe"
                onPress={retranscribe}
                palette={palette}
                variant="secondary"
                style={styles.flexButton}
              />
              <AppButton
                label={`${speed.toFixed(2)}× speed`}
                onPress={() =>
                  setSpeed(value => (value >= 1.5 ? 0.5 : value + 0.25))
                }
                palette={palette}
                variant="secondary"
                style={styles.flexButton}
              />
              <AppButton
                label="Stop audio"
                onPress={stopTimeline}
                palette={palette}
                variant="secondary"
                style={styles.flexButton}
              />
            </View>
          </View>

          <Text
            style={[
              layout.sectionTitle,
              styles.linesTitle,
              { color: palette.text },
            ]}
          >
            {document.lines.length} lyric lines
          </Text>
          {document.lines.map((line, index) => {
            const selected = selectedId === line.id;
            const active = activeLineId === line.id;
            return (
              <View
                key={line.id}
                onLayout={event => {
                  lineOffsets.current[line.id] = event.nativeEvent.layout.y;
                }}
                style={[
                  layout.card,
                  styles.lineCard,
                  {
                    backgroundColor: active
                      ? palette.primarySoft
                      : palette.surface,
                    borderColor:
                      selected || active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[styles.lineNumber, { color: palette.muted }]}>
                  LINE {index + 1} · {formatClock(line.startMs)} →{' '}
                  {formatClock(line.endMs)}
                </Text>
                <TextInput
                  multiline
                  onChangeText={text => updateLine(line.id, { text })}
                  onFocus={() => {
                    setSelectedId(line.id);
                    beginTextEdit(line.id);
                  }}
                  onBlur={() => {
                    textEditId.current = null;
                  }}
                  style={[
                    styles.lyricInput,
                    styles.lyricDirection,
                    {
                      backgroundColor: palette.surfaceRaised,
                      color: palette.text,
                    },
                  ]}
                  value={line.text}
                />
                {selected ? (
                  <View style={styles.editorActions}>
                    <View style={styles.timingRow}>
                      <View style={styles.timingField}>
                        <Text
                          style={[styles.smallLabel, { color: palette.muted }]}
                        >
                          START SECONDS
                        </Text>
                        <TextInput
                          key={`${line.id}-start-${line.startMs}`}
                          defaultValue={(line.startMs / 1000).toFixed(3)}
                          keyboardType="decimal-pad"
                          onEndEditing={event =>
                            commitTimestamp(
                              line.id,
                              'startMs',
                              event.nativeEvent.text,
                            )
                          }
                          style={[
                            styles.timingInput,
                            {
                              backgroundColor: palette.surfaceRaised,
                              color: palette.text,
                            },
                          ]}
                        />
                      </View>
                      <View style={styles.timingField}>
                        <Text
                          style={[styles.smallLabel, { color: palette.muted }]}
                        >
                          END SECONDS
                        </Text>
                        <TextInput
                          key={`${line.id}-end-${line.endMs}`}
                          defaultValue={(line.endMs / 1000).toFixed(3)}
                          keyboardType="decimal-pad"
                          onEndEditing={event =>
                            commitTimestamp(
                              line.id,
                              'endMs',
                              event.nativeEvent.text,
                            )
                          }
                          style={[
                            styles.timingInput,
                            {
                              backgroundColor: palette.surfaceRaised,
                              color: palette.text,
                            },
                          ]}
                        />
                      </View>
                    </View>
                    <View style={styles.buttonRow}>
                      <AppButton
                        label="Replay"
                        onPress={() =>
                          playLyricsLine(
                            project.id,
                            line.startMs,
                            line.endMs,
                            speed,
                            false,
                          )
                        }
                        palette={palette}
                        style={styles.flexButton}
                      />
                      <AppButton
                        label="Loop line"
                        onPress={() =>
                          playLyricsLine(
                            project.id,
                            line.startMs,
                            line.endMs,
                            speed,
                            true,
                          )
                        }
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                      <AppButton
                        label={
                          line.instrumental ? 'Mark lyric' : 'Instrumental'
                        }
                        onPress={() => {
                          remember();
                          updateLine(line.id, {
                            instrumental: !line.instrumental,
                          });
                        }}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                    </View>
                    <View style={styles.buttonRow}>
                      <AppButton
                        label="−0.1s"
                        onPress={() => shiftLine(line.id, -100)}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                      <AppButton
                        label="+0.1s"
                        onPress={() => shiftLine(line.id, 100)}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                      <AppButton
                        label="Split"
                        onPress={() => splitLine(line.id)}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                    </View>
                    <View style={styles.buttonRow}>
                      <AppButton
                        label="−0.5s"
                        onPress={() => shiftLine(line.id, -500)}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                      <AppButton
                        label="+0.5s"
                        onPress={() => shiftLine(line.id, 500)}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                    </View>
                    <View style={styles.buttonRow}>
                      <AppButton
                        label="Merge ↑"
                        disabled={index === 0}
                        onPress={() => mergeLine(line.id, -1)}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                      <AppButton
                        label="Merge ↓"
                        disabled={index === document.lines.length - 1}
                        onPress={() => mergeLine(line.id, 1)}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                      <AppButton
                        label="Insert after"
                        onPress={() => insertAfter(line.id)}
                        palette={palette}
                        variant="secondary"
                        style={styles.flexButton}
                      />
                    </View>
                    <AppButton
                      label="Delete line"
                      onPress={() => deleteLine(line.id)}
                      palette={palette}
                      variant="danger"
                    />
                  </View>
                ) : (
                  <AppButton
                    label={
                      active
                        ? 'Playing now · edit line'
                        : 'Edit timing and line'
                    }
                    onPress={() => selectLine(line)}
                    palette={palette}
                    variant="secondary"
                    style={styles.selectButton}
                  />
                )}
              </View>
            );
          })}
        </>
      )}
    </ScrollView>
  );
}

function Field({
  label,
  value,
  palette,
  onFocus,
  onChange,
}: {
  label: string;
  value: string;
  palette: Palette;
  onFocus: () => void;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.smallLabel, { color: palette.muted }]}>{label}</Text>
      <TextInput
        onChangeText={onChange}
        onFocus={onFocus}
        style={[
          styles.input,
          { backgroundColor: palette.surfaceRaised, color: palette.text },
        ]}
        value={value}
      />
    </View>
  );
}

function Timeline({
  durationMs,
  positionMs,
  palette,
  onSeek,
}: {
  durationMs: number;
  positionMs: number;
  palette: Palette;
  onSeek: (positionMs: number) => void;
}) {
  const [width, setWidth] = useState(1);
  const progress =
    durationMs > 0 ? Math.max(0, Math.min(1, positionMs / durationMs)) : 0;
  return (
    <Pressable
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityLabel="Lyrics playback position"
      accessibilityRole="adjustable"
      accessibilityValue={{
        min: 0,
        max: Math.max(0, Math.round(durationMs / 1000)),
        now: Math.round(positionMs / 1000),
        text: formatClock(positionMs),
      }}
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'increment')
          onSeek(positionMs + 5000);
        if (event.nativeEvent.actionName === 'decrement')
          onSeek(positionMs - 5000);
      }}
      onLayout={event => setWidth(Math.max(1, event.nativeEvent.layout.width))}
      onPress={event =>
        onSeek((event.nativeEvent.locationX / width) * durationMs)
      }
      style={[styles.timeline, { backgroundColor: palette.primarySoft }]}
    >
      <View
        style={[
          styles.timelineFill,
          { backgroundColor: palette.primary, width: `${progress * 100}%` },
        ]}
      />
      <View
        style={[
          styles.timelineThumb,
          { backgroundColor: palette.primary, left: `${progress * 100}%` },
        ]}
      />
    </Pressable>
  );
}

function closestSpace(text: string): number {
  const middle = Math.floor(text.length / 2);
  const after = text.indexOf(' ', middle);
  const before = text.lastIndexOf(' ', middle);
  if (after < 0 && before < 0) return middle;
  if (after < 0) return before;
  if (before < 0) return after;
  return after - middle < middle - before ? after : before;
}

function formatClock(milliseconds: number): string {
  const minutes = Math.floor(milliseconds / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1000);
  const millis = milliseconds % 1000;
  return `${minutes}:${seconds.toString().padStart(2, '0')}.${millis
    .toString()
    .padStart(3, '0')}`;
}

function newLineId(): string {
  return `line-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function languageName(code: string): string {
  const names: Record<string, string> = {
    ar: 'Arabic',
    de: 'German',
    en: 'English',
    es: 'Spanish',
    fr: 'French',
    hi: 'Hindi',
    it: 'Italian',
    ja: 'Japanese',
    ko: 'Korean',
    pt: 'Portuguese',
    ru: 'Russian',
    tr: 'Turkish',
    und: 'Undetermined',
    zh: 'Chinese',
  };
  return names[code] ?? code.toUpperCase();
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'The lyrics operation failed.';
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  back: { alignSelf: 'flex-start', marginBottom: 18, minHeight: 42 },
  title: { marginTop: 8 },
  panel: { gap: 12, marginTop: 20 },
  action: { marginTop: 4 },
  progressArea: { gap: 12, marginTop: 8 },
  progressTrack: { borderRadius: 5, height: 10, overflow: 'hidden' },
  progressFill: { borderRadius: 5, height: 10 },
  playbackClock: {
    fontSize: 20,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
    textAlign: 'center',
  },
  timeline: {
    borderRadius: 8,
    height: 16,
    justifyContent: 'center',
    overflow: 'visible',
  },
  timelineFill: { borderRadius: 8, height: 16 },
  timelineThumb: {
    borderRadius: 10,
    height: 20,
    marginLeft: -4,
    position: 'absolute',
    width: 8,
  },
  syncHelp: { fontSize: 12, lineHeight: 18 },
  input: {
    borderRadius: 11,
    fontSize: 15,
    minHeight: 45,
    paddingHorizontal: 12,
  },
  fieldRow: { flexDirection: 'row', gap: 10 },
  field: { flex: 1, gap: 5 },
  smallLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  detected: { fontSize: 12 },
  buttonRow: { flexDirection: 'row', gap: 8 },
  flexButton: { flex: 1, minHeight: 42, paddingHorizontal: 6 },
  searchRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  searchInput: {
    borderRadius: 10,
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 10,
  },
  replaceButton: { minHeight: 44, paddingHorizontal: 10 },
  linesTitle: { marginTop: 24 },
  lineCard: { marginBottom: 12, padding: 13 },
  lineNumber: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  lyricInput: {
    borderRadius: 11,
    fontSize: 16,
    lineHeight: 23,
    minHeight: 54,
    padding: 11,
    textAlignVertical: 'top',
  },
  lyricDirection: { writingDirection: 'auto' },
  editorActions: { gap: 8, marginTop: 10 },
  timingRow: { flexDirection: 'row', gap: 8 },
  timingField: { flex: 1, gap: 4 },
  timingInput: {
    borderRadius: 10,
    fontSize: 15,
    minHeight: 42,
    paddingHorizontal: 10,
  },
  selectButton: { marginTop: 9, minHeight: 40 },
});
