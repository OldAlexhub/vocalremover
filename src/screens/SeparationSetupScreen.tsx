import React, {useEffect, useMemo, useState} from 'react';
import {ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import {AppButton} from '../components/AppButton';
import {ScreenHeader} from '../components/ScreenHeader';
import {getMetadata} from '../native/MediaTools';
import {getAdvancedModelStatus, getModelStatus} from '../native/Separation';
import {layout} from '../theme';
import type {ImportedMedia, MediaMetadata, ModelStatus, Palette, SeparationMode} from '../types';
import {estimateWorkingStorage, formatBytes} from '../utils/media';

export function SeparationSetupScreen({
  media,
  palette,
  onBack,
  onOpenModels,
  onStart,
}: {
  media: ImportedMedia;
  palette: Palette;
  onBack: () => void;
  onOpenModels: () => void;
  onStart: (mode: SeparationMode) => void;
}) {
  const [metadata, setMetadata] = useState<MediaMetadata | null>(null);
  const [model, setModel] = useState<ModelStatus | null>(null);
  const [advancedModel, setAdvancedModel] = useState<ModelStatus | null>(null);
  const [mode, setMode] = useState<SeparationMode>('2-stem');

  useEffect(() => {
    getMetadata(media.uri).then(setMetadata).catch(() => setMetadata(null));
    getModelStatus().then(setModel).catch(() => setModel(null));
    getAdvancedModelStatus().then(setAdvancedModel).catch(() => setAdvancedModel(null));
  }, [media.uri]);

  const storage = useMemo(
    () => (metadata ? estimateWorkingStorage(metadata, mode) : 0),
    [metadata, mode],
  );
  const selectedModelReady = mode === '2-stem'
    ? model?.valid === true
    : advancedModel?.valid === true && advancedModel.capable !== false;

  return (
    <View style={[layout.screen, {backgroundColor: palette.background}]}>
      <ScreenHeader title="Separation setup" palette={palette} onBack={onBack} />
      <ScrollView contentContainerStyle={layout.scrollContent}>
        <Text style={[layout.sectionTitle, {color: palette.text}]}>Available output</Text>
        <ModeCard mode="2-stem" title="2 stems" output="Vocals + instrumental" note="Fastest option. Real Spleeter FP16 inference with segmented, crossfaded processing." selected={mode === '2-stem'} onPress={setMode} palette={palette} />
        <ModeCard mode="4-stem" title="4 stems" output="Vocals + drums + bass + other" note="HT-Demucs 6s inference; guitar, piano, and residual channels are combined into Other." selected={mode === '4-stem'} onPress={setMode} palette={palette} />
        <ModeCard mode="6-stem" title="6 stems" output="Vocals + drums + bass + guitar + piano + other" note="Most demanding. Guitar and piano separation can be less accurate depending on the song." selected={mode === '6-stem'} onPress={setMode} palette={palette} />

        <View
          style={[
            layout.card,
            styles.estimate,
            {backgroundColor: palette.surface, borderColor: palette.border},
          ]}>
          <Text style={[layout.label, {color: palette.muted}]}>CONSERVATIVE WORKING-SPACE ESTIMATE</Text>
          <Text style={[styles.storage, {color: palette.text}]}>
            {storage > 0 ? formatBytes(storage) : 'Calculating…'}
          </Text>
          <Text style={[styles.note, {color: palette.muted}]}>
            Two-stem mode requires at least 512 MB free. Advanced modes require at least 1.5 GB free and about 1.1 GB runtime memory. Longer files take substantially longer on mobile CPUs.
          </Text>
        </View>

        {selectedModelReady ? (
          <View style={[layout.card, styles.ready, {backgroundColor: palette.surface, borderColor: palette.success}]}>
            <Text style={[styles.blockTitle, {color: palette.success}]}>Verified model ready</Text>
            <Text style={[layout.body, {color: palette.text}]}>The verified {mode === '2-stem' ? 'Essential' : 'Advanced'} pack is ready. Processing stays local.</Text>
          </View>
        ) : (
          <View style={[layout.card, styles.ready, {backgroundColor: palette.surface, borderColor: palette.warning}]}>
            <Text style={[styles.blockTitle, {color: palette.warning}]}>{mode === '2-stem' ? 'Essential model required' : 'Advanced model or stronger device required'}</Text>
            <Text style={[layout.body, {color: palette.text}]}>
              {mode === '2-stem'
                ? 'The free MIT-licensed Spleeter pack normally installs automatically on first launch.'
                : advancedModel?.capabilityMessage ?? 'Install the optional free MIT-licensed HT-Demucs pack before starting.'}
            </Text>
            <AppButton label="Open model manager" onPress={onOpenModels} palette={palette} variant="secondary" style={styles.modelButton} />
          </View>
        )}

        <AppButton
          disabled={!selectedModelReady || !metadata}
          label={`Start real ${mode} separation`}
          onPress={() => onStart(mode)}
          palette={palette}
          style={styles.start}
        />
      </ScrollView>
    </View>
  );
}

function ModeCard({
  mode,
  title,
  output,
  note,
  selected,
  onPress,
  palette,
}: {
  mode: SeparationMode;
  title: string;
  output: string;
  note: string;
  selected: boolean;
  onPress: (mode: SeparationMode) => void;
  palette: Palette;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="radio"
      accessibilityState={{checked: selected}}
      onPress={() => onPress(mode)}
      style={[
        layout.card,
        styles.mode,
        {
          backgroundColor: selected ? palette.primarySoft : palette.surface,
          borderColor: selected ? palette.primary : palette.border,
        },
      ]}>
      <Text style={[styles.modeTitle, {color: palette.text}]}>{title}</Text>
      <Text style={[styles.output, {color: palette.text}]}>{output}</Text>
      <Text style={[styles.note, {color: palette.muted}]}>{note}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  mode: {marginBottom: 12},
  modeTitle: {fontSize: 19, fontWeight: '800'},
  output: {fontSize: 14, fontWeight: '700', marginTop: 8},
  note: {fontSize: 13, lineHeight: 19, marginTop: 5},
  estimate: {marginBottom: 16, marginTop: 12},
  storage: {fontSize: 25, fontWeight: '800', marginTop: 7},
  ready: {marginBottom: 14},
  blockTitle: {fontSize: 17, fontWeight: '800', marginBottom: 7},
  modelButton: {marginTop: 14},
  start: {marginTop: 4},
});
