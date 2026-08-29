import React, {useEffect, useMemo, useState} from 'react';
import {Alert, ScrollView, StyleSheet, Text, View} from 'react-native';

import {AppButton} from '../components/AppButton';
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
import {layout} from '../theme';
import type {AudioExportFormat, Palette, SeparationProject} from '../types';

export function StemStudioScreen({
  project,
  palette,
  onBack,
}: {
  project: SeparationProject;
  palette: Palette;
  onBack: () => void;
}) {
  const [studio, setStudio] = useState<StudioProject | null>(null);
  const [preset, setPreset] = useState<MixPreset | null>(null);
  const [positionMs, setPositionMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState<'save' | 'mix-wav' | 'mix-m4a' | 'zip' | null>(null);
  const [exportProgress, setExportProgress] = useState<StudioExportProgress | null>(null);

  useEffect(() => {
    openStudioProject(project.id)
      .then(value => {
        setStudio(value);
        setPreset(normalizePreset(value));
      })
      .catch(error => Alert.alert('Stem Studio unavailable', errorMessage(error)));
    const playback = onStudioPlayback(event => {
      setPositionMs(event.positionMs);
      setPlaying(event.playing);
      if (!event.playing) setPaused(false);
    });
    const errors = onStudioError(event => Alert.alert('Playback stopped', event.message));
    const exporting = onStudioExportProgress(setExportProgress);
    return () => {
      stopStudioPlayback();
      playback.remove();
      errors.remove();
      exporting.remove();
    };
  }, [project.id]);

  useEffect(() => {
    if (playing && preset) updateStudioMix(project.id, preset).catch(() => undefined);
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

  const changeStem = (id: string, update: Partial<MixPreset['stems'][string]>) => {
    if (!preset) return;
    setPreset({...preset, stems: {...preset.stems, [id]: {...preset.stems[id], ...update}}});
  };

  const runSave = async () => {
    if (!preset) return;
    setBusy('save');
    try {
      await saveStudioPreset(project.id, preset);
      Alert.alert('Mix preset saved', 'Levels, balance, loop, master volume, and speed were saved locally.');
    } catch (error) {
      Alert.alert('Could not save preset', errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const runExport = async (kind: 'mix-wav' | 'mix-m4a' | 'zip') => {
    if (!preset) return;
    setBusy(kind);
    const format: AudioExportFormat | null = kind === 'mix-m4a' ? 'm4a' : kind === 'mix-wav' ? 'wav' : null;
    setExportProgress(format ? {progress: 0, phase: format === 'm4a' ? 'Preparing M4A encoder' : 'Preparing WAV renderer'} : null);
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
      <View style={[layout.screen, styles.center, {backgroundColor: palette.background}]}>
        <Text style={[layout.title, {color: palette.text}]}>Preparing Stem Studio…</Text>
        <AppButton label="Back" onPress={onBack} palette={palette} variant="secondary" style={styles.loadingBack} />
      </View>
    );
  }

  return (
    <ScrollView style={[layout.screen, {backgroundColor: palette.background}]} contentContainerStyle={layout.scrollContent}>
      <Text style={[layout.label, {color: palette.primary}]}>NATIVE SYNCHRONIZED MIXER</Text>
      <Text style={[layout.title, styles.title, {color: palette.text}]}>Stem Studio</Text>
      <Text style={[layout.subtitle, {color: palette.muted}]}>{studio.name}</Text>

      <View style={[layout.card, styles.transport, {backgroundColor: palette.surface, borderColor: palette.border}]}>
        <Text style={[styles.clock, {color: palette.text}]}>{clock(positionMs)} / {clock(durationMs)}</Text>
        <Waveform values={waveform} progress={durationMs ? positionMs / durationMs : 0} palette={palette} />
        <View style={styles.row}>
          <AppButton label="−10s" onPress={() => seek(positionMs - 10_000)} palette={palette} variant="secondary" style={styles.flex} />
          <AppButton label={!playing ? 'Play' : paused ? 'Resume' : 'Pause'} onPress={togglePause} palette={palette} style={styles.flex} />
          <AppButton label="+10s" onPress={() => seek(positionMs + 10_000)} palette={palette} variant="secondary" style={styles.flex} />
        </View>
        <View style={styles.row}>
          <AppButton label={`${preset.speed.toFixed(2)}×`} onPress={() => setPreset({...preset, speed: preset.speed >= 1.5 ? 0.5 : preset.speed + 0.25})} palette={palette} variant="secondary" style={styles.flex} />
          <AppButton label="Loop start" onPress={() => setPreset({...preset, loopStartMs: positionMs})} palette={palette} variant="secondary" style={styles.flex} />
          <AppButton label="Loop end" onPress={() => setPreset({...preset, loopEndMs: Math.max(positionMs, preset.loopStartMs + 100)})} palette={palette} variant="secondary" style={styles.flex} />
        </View>
        <AppButton
          label={preset.loopEnabled ? `Loop on · ${clock(preset.loopStartMs)}–${clock(Math.min(preset.loopEndMs, durationMs))}` : 'Loop off'}
          onPress={() => setPreset({...preset, loopEnabled: !preset.loopEnabled})}
          palette={palette}
          variant="secondary"
        />
      </View>

      <View style={[layout.card, styles.master, {backgroundColor: palette.surface, borderColor: palette.border}]}>
        <Text style={[styles.stemTitle, {color: palette.text}]}>Master volume · {Math.round(preset.masterVolume * 100)}%</Text>
        <StepControl onDecrease={() => setPreset({...preset, masterVolume: clamp(preset.masterVolume - 0.1, 0, 1.5)})} onIncrease={() => setPreset({...preset, masterVolume: clamp(preset.masterVolume + 0.1, 0, 1.5)})} palette={palette} />
      </View>

      {studio.stems.map(stem => (
        <StemStrip key={stem.id} stem={stem} mix={preset.stems[stem.id]} palette={palette} onChange={update => changeStem(stem.id, update)} />
      ))}

      <View style={[layout.card, styles.exports, {backgroundColor: palette.surface, borderColor: palette.border}]}>
        <Text style={[styles.stemTitle, {color: palette.text}]}>Save and export</Text>
        {exportProgress ? <Text style={{color: palette.muted}}>{exportProgress.phase} · {Math.round(exportProgress.progress * 100)}%</Text> : null}
        <AppButton label="Save mix preset" loading={busy === 'save'} disabled={busy !== null} onPress={runSave} palette={palette} />
        <AppButton label="Export custom mix WAV" loading={busy === 'mix-wav'} disabled={busy !== null} onPress={() => runExport('mix-wav')} palette={palette} />
        <AppButton label="Export custom mix M4A" loading={busy === 'mix-m4a'} disabled={busy !== null} onPress={() => runExport('mix-m4a')} palette={palette} />
        <AppButton label="Export stems + lyrics ZIP" loading={busy === 'zip'} disabled={busy !== null} onPress={() => runExport('zip')} palette={palette} variant="secondary" />
      </View>
      <AppButton label="Back to project" onPress={onBack} palette={palette} variant="secondary" style={styles.back} />
    </ScrollView>
  );
}

function StemStrip({stem, mix, palette, onChange}: {stem: StudioStem; mix: MixPreset['stems'][string]; palette: Palette; onChange: (update: Partial<MixPreset['stems'][string]>) => void}) {
  return (
    <View style={[layout.card, styles.stem, {backgroundColor: palette.surface, borderColor: mix.solo ? palette.primary : palette.border}]}>
      <Text style={[styles.stemTitle, {color: palette.text}]}>{stem.label}</Text>
      <Waveform values={stem.waveform} progress={0} palette={palette} />
      <View style={styles.row}>
        <AppButton label={mix.mute ? 'Muted' : 'Mute'} onPress={() => onChange({mute: !mix.mute})} palette={palette} variant="secondary" style={styles.flex} />
        <AppButton label={mix.solo ? 'Soloed' : 'Solo'} onPress={() => onChange({solo: !mix.solo})} palette={palette} variant="secondary" style={styles.flex} />
      </View>
      <Text style={[styles.value, {color: palette.muted}]}>Volume {Math.round(mix.volume * 100)}%</Text>
      <StepControl onDecrease={() => onChange({volume: clamp(mix.volume - 0.1, 0, 1.5)})} onIncrease={() => onChange({volume: clamp(mix.volume + 0.1, 0, 1.5)})} palette={palette} />
      <Text style={[styles.value, {color: palette.muted}]}>Balance {mix.pan === 0 ? 'center' : mix.pan < 0 ? `${Math.round(-mix.pan * 100)}% left` : `${Math.round(mix.pan * 100)}% right`}</Text>
      <StepControl onDecrease={() => onChange({pan: clamp(mix.pan - 0.1, -1, 1)})} onIncrease={() => onChange({pan: clamp(mix.pan + 0.1, -1, 1)})} palette={palette} />
    </View>
  );
}

function StepControl({onDecrease, onIncrease, palette}: {onDecrease: () => void; onIncrease: () => void; palette: Palette}) {
  return (
    <View style={styles.row}>
      <AppButton label="−" onPress={onDecrease} palette={palette} variant="secondary" style={styles.flex} />
      <AppButton label="+" onPress={onIncrease} palette={palette} variant="secondary" style={styles.flex} />
    </View>
  );
}

function Waveform({values, progress, palette}: {values: number[]; progress: number; palette: Palette}) {
  const stride = Math.max(1, Math.ceil(values.length / 72));
  const shown = values.filter((_, index) => index % stride === 0).slice(0, 72);
  return (
    <View accessibilityLabel="Audio waveform" style={[styles.waveform, {backgroundColor: palette.surfaceRaised}]}>
      {shown.map((value, index) => (
        <View key={index} style={[styles.waveBar, {height: Math.max(2, value * 46), backgroundColor: index / Math.max(1, shown.length - 1) <= progress ? palette.primary : palette.muted}]} />
      ))}
    </View>
  );
}

function normalizePreset(project: StudioProject): MixPreset {
  const stems = {...project.preset.stems};
  project.stems.forEach(stem => {
    stems[stem.id] ??= {volume: 1, pan: 0, mute: false, solo: false};
  });
  return {...project.preset, loopEndMs: Math.min(project.preset.loopEndMs, project.durationMs), stems};
}

const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, Number(value.toFixed(2))));
const clock = (milliseconds: number) => `${Math.floor(milliseconds / 60_000)}:${Math.floor(milliseconds / 1000 % 60).toString().padStart(2, '0')}.${Math.floor(milliseconds % 1000 / 100)}`;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'The native studio action failed.';

const styles = StyleSheet.create({
  center: {alignItems: 'center', justifyContent: 'center'},
  loadingBack: {marginTop: 20, minWidth: 160},
  title: {marginTop: 8},
  transport: {gap: 12, marginTop: 18},
  clock: {fontSize: 22, fontVariant: ['tabular-nums'], fontWeight: '800', textAlign: 'center'},
  waveform: {alignItems: 'center', borderRadius: 10, flexDirection: 'row', height: 58, justifyContent: 'space-evenly', overflow: 'hidden', paddingHorizontal: 5},
  waveBar: {borderRadius: 1, width: 2},
  row: {flexDirection: 'row', gap: 9},
  flex: {flex: 1, minHeight: 45, paddingHorizontal: 7},
  master: {gap: 11, marginTop: 14},
  stem: {gap: 10, marginTop: 14},
  stemTitle: {fontSize: 18, fontWeight: '800'},
  value: {fontSize: 13, fontWeight: '700'},
  exports: {gap: 11, marginTop: 18},
  back: {marginTop: 18},
});
