import React, {useState} from 'react';
import {Alert, ScrollView, StyleSheet, Text, View} from 'react-native';

import {AppButton} from '../components/AppButton';
import {saveStem, shareStem, type StemName} from '../native/Separation';
import {layout} from '../theme';
import type {AudioExportFormat, Palette, SeparationProject} from '../types';

type ActiveAction = `${'save' | 'share'}-${StemName}` | null;

export function ResultScreen({project, palette, onDone, onOpenLyrics, onOpenStudio}: {project: SeparationProject; palette: Palette; onDone: () => void; onOpenLyrics: () => void; onOpenStudio: () => void}) {
  const [active, setActive] = useState<ActiveAction>(null);
  const stems = Object.entries(project.stems ?? {
    vocals: project.vocalsPath,
    ...(project.instrumentalPath ? {instrumental: project.instrumentalPath} : {}),
  }) as Array<[StemName, string]>;

  const save = async (stem: StemName, format: AudioExportFormat) => {
    setActive(`save-${stem}`);
    try {
      const result = await saveStem(project.id, stem, format);
      if (result) {
        const label = format === 'm4a' ? 'M4A' : 'WAV';
        Alert.alert(`${label} saved`, 'Android finished writing the selected stem to your chosen location.');
      }
    } catch (error) {
      Alert.alert(`Could not save ${format === 'm4a' ? 'M4A' : 'WAV'}`, errorMessage(error));
    } finally {
      setActive(null);
    }
  };

  const chooseSaveFormat = (stem: StemName) => {
    Alert.alert(
      `Save ${stemLabel(stem)}`,
      'Choose lossless WAV or a smaller 192 kbps AAC-LC M4A copy.',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'WAV', onPress: () => save(stem, 'wav')},
        {text: 'M4A', onPress: () => save(stem, 'm4a')},
      ],
    );
  };

  const share = async (stem: StemName) => {
    setActive(`share-${stem}`);
    try {
      await shareStem(project.id, stem);
    } catch (error) {
      Alert.alert('Could not share WAV', errorMessage(error));
    } finally {
      setActive(null);
    }
  };

  return (
    <ScrollView style={[layout.screen, {backgroundColor: palette.background}]} contentContainerStyle={layout.scrollContent}>
      <Text style={[layout.label, {color: palette.success}]}>{project.mode.toUpperCase()} PROJECT</Text>
      <Text style={[layout.title, styles.title, {color: palette.text}]}>{project.name}</Text>
      <Text style={[layout.subtitle, {color: palette.muted}]}>Lossless 44.1 kHz WAV stems generated locally, with compact M4A saves available.</Text>

      {stems.map(([stem, path]) => (
        <StemCard key={stem} title={stemLabel(stem)} stem={stem} path={path} active={active} palette={palette} onSave={chooseSaveFormat} onShare={share} />
      ))}

      <Text style={[styles.safety, {color: palette.muted}]}>Saving creates a new WAV or M4A copy through Android’s document picker. Sharing remains lossless WAV and grants temporary read access. Neither action overwrites the imported source.</Text>
      <View style={[layout.card, styles.lyrics, {backgroundColor: palette.surface, borderColor: palette.border}]}>
        <Text style={[styles.stemTitle, {color: palette.text}]}>Stem Studio</Text>
        <Text style={[styles.lyricsCopy, {color: palette.muted}]}>Play every stem through one synchronized native mixer, adjust mute, solo, volume, balance, speed, and loop settings, then export the resulting mix.</Text>
        <AppButton label="Open Stem Studio" onPress={onOpenStudio} palette={palette} style={styles.lyricsAction} />
      </View>
      <View style={[layout.card, styles.lyrics, {backgroundColor: palette.surface, borderColor: palette.border}]}>
        <Text style={[styles.stemTitle, {color: palette.text}]}>Synchronized lyrics</Text>
        <Text style={[styles.lyricsCopy, {color: palette.muted}]}>Detect the language and transcribe this project’s isolated vocals locally, then edit and export TXT, LRC, or SRT.</Text>
        <AppButton label="Generate or edit lyrics" onPress={onOpenLyrics} palette={palette} style={styles.lyricsAction} />
      </View>
      <AppButton label="Back to projects" onPress={onDone} palette={palette} variant="secondary" style={styles.done} />
    </ScrollView>
  );
}

function StemCard({
  title,
  stem,
  path,
  active,
  palette,
  onSave,
  onShare,
}: {
  title: string;
  stem: StemName;
  path: string;
  active: ActiveAction;
  palette: Palette;
  onSave: (stem: StemName) => void;
  onShare: (stem: StemName) => void;
}) {
  return (
    <View style={[layout.card, styles.stem, {backgroundColor: palette.surface, borderColor: palette.border}]}>
      <Text style={[styles.stemTitle, {color: palette.text}]}>{title}</Text>
      <Text selectable numberOfLines={2} style={[styles.path, {color: palette.muted}]}>{path}</Text>
      <View style={styles.actions}>
        <AppButton label={`Save ${title}`} loading={active === `save-${stem}`} disabled={active !== null} onPress={() => onSave(stem)} palette={palette} style={styles.action} />
        <AppButton label="Share" loading={active === `share-${stem}`} disabled={active !== null} onPress={() => onShare(stem)} palette={palette} variant="secondary" style={styles.action} />
      </View>
    </View>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The Android output action failed.';
}

function stemLabel(stem: StemName): string {
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

const styles = StyleSheet.create({
  title: {marginTop: 8},
  stem: {marginTop: 14},
  stemTitle: {fontSize: 19, fontWeight: '800'},
  path: {fontFamily: 'monospace', fontSize: 10, lineHeight: 15, marginTop: 9},
  actions: {flexDirection: 'row', gap: 10, marginTop: 16},
  action: {flex: 1, minHeight: 48, paddingHorizontal: 8},
  safety: {fontSize: 12, lineHeight: 18, marginTop: 16},
  lyrics: {marginTop: 18},
  lyricsCopy: {fontSize: 13, lineHeight: 19, marginTop: 7},
  lyricsAction: {marginTop: 14},
  done: {marginTop: 18},
});
