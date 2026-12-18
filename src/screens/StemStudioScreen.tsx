import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AppButton } from '../components/AppButton';
import {
  exportStudioMix,
  exportStudioZip,
  onStudioError,
  onStudioExportProgress,
  onStudioPlayback,
  openStudioProject,
  pauseStudioPlayback,
  resumeStudioPlayback,
  saveStudioPreset,
  seekStudioPlayback,
  startStudioPlayback,
  stopStudioPlayback,
  updateStudioMix,
  type MixPreset,
  type StudioExportProgress,
  type StudioProject,
  type StudioStem,
} from '../native/Studio';
import { layout } from '../theme';
import type { AudioExportFormat, Palette, SeparationProject } from '../types';

type StemStudioProps = {
  project: SeparationProject;
  palette: Palette;
  onBack: () => void;
};

export function StemStudioScreen(props: StemStudioProps) {
  return (
    <StudioErrorBoundary
      projectId={props.project.id}
      palette={props.palette}
      onBack={props.onBack}
    >
      <StemStudioContent {...props} />
    </StudioErrorBoundary>
  );
}

class StudioErrorBoundary extends React.Component<
  {
    children: React.ReactNode;
    projectId: string;
    palette: Palette;
    onBack: () => void;
  },
  { message: string | null }
> {
  state = { message: null };

  static getDerivedStateFromError(error: unknown) {
    return { message: errorMessage(error) };
  }

  componentDidUpdate(previous: Readonly<{ projectId: string }>) {
    if (previous.projectId !== this.props.projectId && this.state.message) {
      this.setState({ message: null });
    }
  }

  render() {
    if (!this.state.message) return this.props.children;
    return (
      <View
        style={[
          layout.screen,
          styles.center,
          { backgroundColor: this.props.palette.background },
        ]}
      >
        <Text style={[layout.title, { color: this.props.palette.text }]}>
          Stem Studio recovered
        </Text>
        <Text style={[styles.loadError, { color: this.props.palette.muted }]}>
          {this.state.message}
        </Text>
        <AppButton
          label="Back to project"
          onPress={this.props.onBack}
          palette={this.props.palette}
          variant="secondary"
          style={styles.loadingBack}
        />
      </View>
    );
  }
}

function StemStudioContent({ project, palette, onBack }: StemStudioProps) {
  const [studio, setStudio] = useState<StudioProject | null>(null);
  const [preset, setPreset] = useState<MixPreset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [positionMs, setPositionMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState<
    'save' | 'mix-wav' | 'mix-m4a' | 'zip' | null
  >(null);
  const [exportProgress, setExportProgress] =
    useState<StudioExportProgress | null>(null);

  useEffect(() => {
    let mounted = true;
    setStudio(null);
    setPreset(null);
    setLoadError(null);
    openStudioProject(project.id)
      .then(value => {
        if (!mounted) return;
        setStudio(value);
        setPreset(normalizeStudioPreset(value));
      })
      .catch(error => {
        if (mounted) setLoadError(errorMessage(error));
      });

    let playback: { remove(): void } | null = null;
    let errors: { remove(): void } | null = null;
    let exporting: { remove(): void } | null = null;
    try {
      playback = onStudioPlayback(event => {
        if (!mounted) return;
        setPositionMs(event.positionMs);
        setPlaying(event.playing);
        if (!event.playing) setPaused(false);
      });
      errors = onStudioError(event =>
        Alert.alert('Playback stopped', event.message),
      );
      exporting = onStudioExportProgress(event => {
        if (mounted) setExportProgress(event);
      });
    } catch (error) {
      setLoadError(errorMessage(error));
    }
    return () => {
      mounted = false;
      try {
        stopStudioPlayback();
      } catch {
        // A missing native module must not turn navigation into a fatal error.
      }
      playback?.remove();
      errors?.remove();
      exporting?.remove();
    };
  }, [loadAttempt, project.id]);

  useEffect(() => {
    if (playing && preset)
      updateStudioMix(project.id, preset).catch(() => undefined);
  }, [playing, preset, project.id]);

  const durationMs = studio?.durationMs ?? 0;
  const waveform = useMemo(() => studio?.stems[0]?.waveform ?? [], [studio]);

  const start = async () => {
    if (!preset) return;
    try {
      await startStudioPlayback(project.id, preset, positionMs);
      setPlaying(true);
      setPaused(false);
    } catch (error) {
      Alert.alert('Could not play stems', errorMessage(error));
    }
  };

  const togglePause = () => {
    if (!playing) {
      start();
    } else if (paused) {
      resumeStudioPlayback();
      setPaused(false);
    } else {
      pauseStudioPlayback();
      setPaused(true);
    }
  };

  const seek = (next: number) => {
    const value = Math.max(0, Math.min(durationMs, next));
    setPositionMs(value);
    seekStudioPlayback(value);
  };

  const changeStem = (
    id: string,
    update: Partial<MixPreset['stems'][string]>,
  ) => {
    if (!preset) return;
    setPreset({
      ...preset,
      stems: { ...preset.stems, [id]: { ...preset.stems[id], ...update } },
    });
  };

  const retry = useCallback(() => setLoadAttempt(value => value + 1), []);

  if (loadError) {
    return (
      <View
        style={[
          layout.screen,
          styles.center,
          { backgroundColor: palette.background },
        ]}
      >
        <Text style={[layout.title, { color: palette.text }]}>
          Stem Studio unavailable
        </Text>
        <Text style={[styles.loadError, { color: palette.muted }]}>
          {loadError}
        </Text>
        <View style={styles.loadActions}>
          <AppButton label="Try again" onPress={retry} palette={palette} />
          <AppButton
            label="Back to project"
            onPress={onBack}
            palette={palette}
            variant="secondary"
          />
        </View>
      </View>
    );
  }

  const runSave = async () => {
    if (!preset) return;
    setBusy('save');
    try {
      await saveStudioPreset(project.id, preset);
      Alert.alert(
        'Mix preset saved',
        'Levels, balance, loop, master volume, and speed were saved locally.',
      );
    } catch (error) {
      Alert.alert('Could not save preset', errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const runExport = async (kind: 'mix-wav' | 'mix-m4a' | 'zip') => {
    if (!preset) return;
    setBusy(kind);
    const format: AudioExportFormat | null =
      kind === 'mix-m4a' ? 'm4a' : kind === 'mix-wav' ? 'wav' : null;
    setExportProgress(
      format
        ? {
            progress: 0,
            phase:
              format === 'm4a'
                ? 'Preparing M4A encoder'
                : 'Preparing WAV renderer',
          }
        : null,
    );
    try {
      const saved = format
        ? await exportStudioMix(project.id, preset, format)
        : await exportStudioZip(project.id);
      if (saved) Alert.alert('Export saved', saved.name);
    } catch (error) {
      Alert.alert('Could not export', errorMessage(error));
    } finally {
      setBusy(null);
      setExportProgress(null);
    }
  };

  if (!studio || !preset) {
    return (
      <View
        style={[
          layout.screen,
          styles.center,
          { backgroundColor: palette.background },
        ]}
      >
        <Text style={[layout.title, { color: palette.text }]}>
          Preparing Stem Studio…
        </Text>
        <AppButton
          label="Back"
          onPress={onBack}
          palette={palette}
          variant="secondary"
          style={styles.loadingBack}
        />
      </View>
    );
  }

  return (
    <ScrollView
      style={[layout.screen, { backgroundColor: palette.background }]}
      contentContainerStyle={layout.scrollContent}
    >
      <Text style={[layout.label, { color: palette.primary }]}>
        NATIVE SYNCHRONIZED MIXER
      </Text>
      <Text style={[layout.title, styles.title, { color: palette.text }]}>
        Stem Studio
      </Text>
      <Text style={[layout.subtitle, { color: palette.muted }]}>
        {studio.name}
      </Text>

      <View
        style={[
          layout.card,
          styles.transport,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.clock, { color: palette.text }]}>
          {clock(positionMs)} / {clock(durationMs)}
        </Text>
        <Waveform
          values={waveform}
          progress={durationMs ? positionMs / durationMs : 0}
          palette={palette}
        />
        <View style={styles.row}>
          <AppButton
            label="−10s"
            onPress={() => seek(positionMs - 10_000)}
            palette={palette}
            variant="secondary"
            style={styles.flex}
          />
          <AppButton
            label={!playing ? 'Play' : paused ? 'Resume' : 'Pause'}
            onPress={togglePause}
            palette={palette}
            style={styles.flex}
          />
          <AppButton
            label="+10s"
            onPress={() => seek(positionMs + 10_000)}
            palette={palette}
            variant="secondary"
            style={styles.flex}
          />
        </View>
        <View style={styles.row}>
          <AppButton
            label={`${preset.speed.toFixed(2)}×`}
            onPress={() =>
              setPreset({
                ...preset,
                speed: preset.speed >= 1.5 ? 0.5 : preset.speed + 0.25,
              })
            }
            palette={palette}
            variant="secondary"
            style={styles.flex}
          />
          <AppButton
            label="Loop start"
            onPress={() =>
              setPreset({
                ...preset,
                loopStartMs: positionMs,
                loopEndMs: Math.max(preset.loopEndMs, positionMs + 100),
              })
            }
            palette={palette}
            variant="secondary"
            style={styles.flex}
          />
          <AppButton
            label="Loop end"
            onPress={() =>
              setPreset({
                ...preset,
                loopEndMs: Math.max(positionMs, preset.loopStartMs + 100),
              })
            }
            palette={palette}
            variant="secondary"
            style={styles.flex}
          />
        </View>
        <AppButton
          label={
            preset.loopEnabled
              ? `Loop on · ${clock(preset.loopStartMs)}–${clock(
                  Math.min(preset.loopEndMs, durationMs),
                )}`
              : 'Loop off'
          }
          onPress={() =>
            setPreset({ ...preset, loopEnabled: !preset.loopEnabled })
          }
          palette={palette}
          variant="secondary"
        />
      </View>

      <View
        style={[
          layout.card,
          styles.master,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.stemTitle, { color: palette.text }]}>
          Master volume · {Math.round(preset.masterVolume * 100)}%
        </Text>
        <ValueControl
          value={preset.masterVolume}
          minimum={0}
          maximum={1.5}
          step={0.1}
          onChange={masterVolume => setPreset({ ...preset, masterVolume })}
          palette={palette}
          label="Master volume"
        />
      </View>

      {studio.stems.map(stem => (
        <StemStrip
          key={stem.id}
          stem={stem}
          mix={preset.stems[stem.id]}
          palette={palette}
          onChange={update => changeStem(stem.id, update)}
        />
      ))}

      <View
        style={[
          layout.card,
          styles.exports,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.stemTitle, { color: palette.text }]}>
          Save and export
        </Text>
        {exportProgress ? (
          <Text style={{ color: palette.muted }}>
            {exportProgress.phase} · {Math.round(exportProgress.progress * 100)}
            %
          </Text>
        ) : null}
        <AppButton
          label="Save mix preset"
          loading={busy === 'save'}
          disabled={busy !== null}
          onPress={runSave}
          palette={palette}
        />
        <AppButton
          label="Export custom mix WAV"
          loading={busy === 'mix-wav'}
          disabled={busy !== null}
          onPress={() => runExport('mix-wav')}
          palette={palette}
        />
        <AppButton
          label="Export custom mix M4A"
          loading={busy === 'mix-m4a'}
          disabled={busy !== null}
          onPress={() => runExport('mix-m4a')}
          palette={palette}
        />
        <AppButton
          label="Export stems + lyrics ZIP"
          loading={busy === 'zip'}
          disabled={busy !== null}
          onPress={() => runExport('zip')}
          palette={palette}
          variant="secondary"
        />
      </View>
      <AppButton
        label="Back to project"
        onPress={onBack}
        palette={palette}
        variant="secondary"
        style={styles.back}
      />
    </ScrollView>
  );
}

function StemStrip({
  stem,
  mix,
  palette,
  onChange,
}: {
  stem: StudioStem;
  mix: MixPreset['stems'][string];
  palette: Palette;
  onChange: (update: Partial<MixPreset['stems'][string]>) => void;
}) {
  return (
    <View
      style={[
        layout.card,
        styles.stem,
        {
          backgroundColor: palette.surface,
          borderColor: mix.solo ? palette.primary : palette.border,
        },
      ]}
    >
      <Text style={[styles.stemTitle, { color: palette.text }]}>
        {stem.label}
      </Text>
      <Waveform values={stem.waveform} progress={0} palette={palette} />
      <View style={styles.row}>
        <AppButton
          label={mix.mute ? 'Muted' : 'Mute'}
          onPress={() => onChange({ mute: !mix.mute })}
          palette={palette}
          variant="secondary"
          style={styles.flex}
        />
        <AppButton
          label={mix.solo ? 'Soloed' : 'Solo'}
          onPress={() => onChange({ solo: !mix.solo })}
          palette={palette}
          variant="secondary"
          style={styles.flex}
        />
      </View>
      <Text style={[styles.value, { color: palette.muted }]}>
        Volume {Math.round(mix.volume * 100)}%
      </Text>
      <ValueControl
        value={mix.volume}
        minimum={0}
        maximum={1.5}
        step={0.1}
        onChange={volume => onChange({ volume })}
        palette={palette}
        label={`${stem.label} volume`}
      />
      <Text style={[styles.value, { color: palette.muted }]}>
        Balance{' '}
        {mix.pan === 0
          ? 'center'
          : mix.pan < 0
          ? `${Math.round(-mix.pan * 100)}% left`
          : `${Math.round(mix.pan * 100)}% right`}
      </Text>
      <ValueControl
        value={mix.pan}
        minimum={-1}
        maximum={1}
        step={0.1}
        onChange={pan => onChange({ pan })}
        palette={palette}
        label={`${stem.label} balance`}
      />
    </View>
  );
}

function ValueControl({
  value,
  minimum,
  maximum,
  step,
  onChange,
  palette,
  label,
}: {
  value: number;
  minimum: number;
  maximum: number;
  step: number;
  onChange: (value: number) => void;
  palette: Palette;
  label: string;
}) {
  const [width, setWidth] = useState(1);
  const safeValue = clamp(finiteNumber(value, minimum), minimum, maximum);
  const progress = clamp(
    (safeValue - minimum) / Math.max(Number.EPSILON, maximum - minimum),
    0,
    1,
  );
  return (
    <View style={styles.row}>
      <AppButton
        label="−"
        onPress={() => onChange(clamp(safeValue - step, minimum, maximum))}
        palette={palette}
        variant="secondary"
        style={styles.adjustButton}
      />
      <Pressable
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        accessibilityLabel={label}
        accessibilityRole="adjustable"
        accessibilityValue={{ min: minimum, max: maximum, now: safeValue }}
        onAccessibilityAction={event => {
          if (event.nativeEvent.actionName === 'increment')
            onChange(clamp(safeValue + step, minimum, maximum));
          if (event.nativeEvent.actionName === 'decrement')
            onChange(clamp(safeValue - step, minimum, maximum));
        }}
        onLayout={event =>
          setWidth(Math.max(1, event.nativeEvent.layout.width))
        }
        onPress={event =>
          onChange(
            clamp(
              minimum +
                (event.nativeEvent.locationX / width) * (maximum - minimum),
              minimum,
              maximum,
            ),
          )
        }
        style={[styles.valueTrack, { backgroundColor: palette.primarySoft }]}
      >
        <View
          style={[
            styles.valueFill,
            { backgroundColor: palette.primary, width: `${progress * 100}%` },
          ]}
        />
      </Pressable>
      <AppButton
        label="+"
        onPress={() => onChange(clamp(safeValue + step, minimum, maximum))}
        palette={palette}
        variant="secondary"
        style={styles.adjustButton}
      />
    </View>
  );
}

function Waveform({
  values,
  progress,
  palette,
}: {
  values: number[];
  progress: number;
  palette: Palette;
}) {
  const stride = Math.max(1, Math.ceil(values.length / 72));
  const shown = values
    .filter((_, index) => index % stride === 0)
    .slice(0, 72)
    .map(value => clamp(finiteNumber(value, 0), 0, 1));
  const safeProgress = clamp(finiteNumber(progress, 0), 0, 1);
  return (
    <View
      accessibilityLabel="Audio waveform"
      style={[styles.waveform, { backgroundColor: palette.surfaceRaised }]}
    >
      {shown.map((value, index) => (
        <View
          key={index}
          style={[
            styles.waveBar,
            {
              height: Math.max(2, value * 46),
              backgroundColor:
                index / Math.max(1, shown.length - 1) <= safeProgress
                  ? palette.primary
                  : palette.muted,
            },
          ]}
        />
      ))}
    </View>
  );
}

export function normalizeStudioPreset(project: StudioProject): MixPreset {
  const raw = (project.preset ?? {}) as Partial<MixPreset>;
  const rawStems = raw.stems && typeof raw.stems === 'object' ? raw.stems : {};
  const durationMs = Math.max(0, finiteNumber(project.durationMs, 0));
  const loopStartMs = clamp(finiteNumber(raw.loopStartMs, 0), 0, durationMs);
  let loopEndMs = clamp(finiteNumber(raw.loopEndMs, durationMs), 0, durationMs);
  if (loopEndMs <= loopStartMs) loopEndMs = durationMs;

  const stems: MixPreset['stems'] = {};
  project.stems.forEach(stem => {
    const item = (rawStems[stem.id] ?? {}) as Partial<
      MixPreset['stems'][string]
    >;
    stems[stem.id] = {
      volume: clamp(finiteNumber(item.volume, 1), 0, 1.5),
      pan: clamp(finiteNumber(item.pan, 0), -1, 1),
      mute: item.mute === true,
      solo: item.solo === true,
    };
  });
  return {
    schemaVersion: 1,
    masterVolume: clamp(finiteNumber(raw.masterVolume, 1), 0, 1.5),
    speed: clamp(finiteNumber(raw.speed, 1), 0.5, 1.5),
    loopEnabled:
      raw.loopEnabled === true && loopEndMs > loopStartMs && durationMs > 0,
    loopStartMs,
    loopEndMs,
    stems,
  };
}

const finiteNumber = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, minimum: number, maximum: number) =>
  Math.max(minimum, Math.min(maximum, Number(value.toFixed(2))));
const clock = (milliseconds: number) =>
  `${Math.floor(milliseconds / 60_000)}:${Math.floor((milliseconds / 1000) % 60)
    .toString()
    .padStart(2, '0')}.${Math.floor((milliseconds % 1000) / 100)}`;
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'The native studio action failed.';

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  loadError: {
    fontSize: 14,
    lineHeight: 21,
    marginTop: 12,
    maxWidth: 420,
    textAlign: 'center',
  },
  loadActions: { gap: 10, marginTop: 20, minWidth: 220 },
  loadingBack: { marginTop: 20, minWidth: 160 },
  title: { marginTop: 8 },
  transport: { gap: 12, marginTop: 18 },
  clock: {
    fontSize: 22,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
    textAlign: 'center',
  },
  waveform: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row',
    height: 58,
    justifyContent: 'space-evenly',
    overflow: 'hidden',
    paddingHorizontal: 5,
  },
  waveBar: { borderRadius: 1, width: 2 },
  row: { flexDirection: 'row', gap: 9 },
  flex: { flex: 1, minHeight: 45, paddingHorizontal: 7 },
  adjustButton: { minHeight: 45, paddingHorizontal: 7, width: 62 },
  valueTrack: {
    alignSelf: 'center',
    borderRadius: 6,
    flex: 1,
    height: 12,
    overflow: 'hidden',
  },
  valueFill: { borderRadius: 6, height: 12 },
  master: { gap: 11, marginTop: 14 },
  stem: { gap: 10, marginTop: 14 },
  stemTitle: { fontSize: 18, fontWeight: '800' },
  value: { fontSize: 13, fontWeight: '700' },
  exports: { gap: 11, marginTop: 18 },
  back: { marginTop: 18 },
});
