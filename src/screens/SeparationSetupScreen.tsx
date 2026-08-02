import React, {useEffect, useMemo, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';

import {AppButton} from '../components/AppButton';
import {ScreenHeader} from '../components/ScreenHeader';
import {getMetadata} from '../native/MediaTools';
import {getModelStatus} from '../native/Separation';
import {layout} from '../theme';
import type {ImportedMedia, MediaMetadata, ModelStatus, Palette} from '../types';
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
  onStart: () => void;
}) {
  const [metadata, setMetadata] = useState<MediaMetadata | null>(null);
  const [model, setModel] = useState<ModelStatus | null>(null);

  useEffect(() => {
    getMetadata(media.uri).then(setMetadata).catch(() => setMetadata(null));
    getModelStatus().then(setModel).catch(() => setModel(null));
  }, [media.uri]);

  const storage = useMemo(
    () => (metadata ? estimateWorkingStorage(metadata, '2-stem') : 0),
    [metadata],
  );

  return (
    <View style={[layout.screen, {backgroundColor: palette.background}]}>
      <ScreenHeader title="Separation setup" palette={palette} onBack={onBack} />
      <ScrollView contentContainerStyle={layout.scrollContent}>
        <Text style={[layout.sectionTitle, {color: palette.text}]}>Available output</Text>
        <View
          style={[
            layout.card,
            styles.mode,
            {backgroundColor: palette.primarySoft, borderColor: palette.primary},
          ]}>
          <Text style={[styles.modeTitle, {color: palette.text}]}>2 stems</Text>
          <Text style={[styles.output, {color: palette.text}]}>Vocals + instrumental</Text>
          <Text style={[styles.note, {color: palette.muted}]}>
            Real Spleeter inference, segmented on-device with crossfaded boundaries. Output is stereo 44.1 kHz WAV.
          </Text>
        </View>

        <View style={[styles.unavailable, {borderColor: palette.border}]}>
          <Text style={[styles.unavailableTitle, {color: palette.muted}]}>4- and 6-stem modes are not exposed</Text>
          <Text style={[styles.note, {color: palette.muted}]}>
            No weight set with sufficiently clear commercial redistribution terms has been integrated for those modes yet.
          </Text>
        </View>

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
            The engine also requires at least 512 MB free before decoding. Longer files take substantially longer on mobile CPUs.
          </Text>
        </View>

        {model?.valid ? (
          <View style={[layout.card, styles.ready, {backgroundColor: palette.surface, borderColor: palette.success}]}>
            <Text style={[styles.blockTitle, {color: palette.success}]}>Verified model ready</Text>
            <Text style={[layout.body, {color: palette.text}]}>Processing stays local after the model pack has been downloaded.</Text>
          </View>
        ) : (
          <View style={[layout.card, styles.ready, {backgroundColor: palette.surface, borderColor: palette.warning}]}>
            <Text style={[styles.blockTitle, {color: palette.warning}]}>Essential model required</Text>
            <Text style={[layout.body, {color: palette.text}]}>
              Install the free MIT-licensed Spleeter pack before starting separation.
            </Text>
            <AppButton label="Open model manager" onPress={onOpenModels} palette={palette} variant="secondary" style={styles.modelButton} />
          </View>
        )}

        <AppButton
          disabled={!model?.valid || !metadata}
          label="Start real 2-stem separation"
          onPress={onStart}
          palette={palette}
          style={styles.start}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  mode: {marginBottom: 12},
  modeTitle: {fontSize: 19, fontWeight: '800'},
  output: {fontSize: 14, fontWeight: '700', marginTop: 8},
  note: {fontSize: 13, lineHeight: 19, marginTop: 5},
  unavailable: {borderBottomWidth: 1, borderTopWidth: 1, marginBottom: 10, paddingVertical: 16},
  unavailableTitle: {fontSize: 15, fontWeight: '700'},
  estimate: {marginBottom: 16, marginTop: 12},
  storage: {fontSize: 25, fontWeight: '800', marginTop: 7},
  ready: {marginBottom: 14},
  blockTitle: {fontSize: 17, fontWeight: '800', marginBottom: 7},
  modelButton: {marginTop: 14},
  start: {marginTop: 4},
});
