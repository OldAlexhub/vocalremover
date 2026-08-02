import React, {useEffect, useState} from 'react';
import {Alert, Image, ScrollView, StyleSheet, Text, View} from 'react-native';

import {AppButton} from '../components/AppButton';
import {pickMedia} from '../native/MediaTools';
import {getModelStatus} from '../native/Separation';
import {getLyricsModelStatus} from '../native/Lyrics';
import {layout} from '../theme';
import type {ImportedMedia, Palette} from '../types';

export function HomeScreen({
  palette,
  onImport,
}: {
  palette: Palette;
  onImport: (media: ImportedMedia) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [twoStemReady, setTwoStemReady] = useState(false);
  const [lyricsReady, setLyricsReady] = useState(false);

  useEffect(() => {
    getModelStatus()
      .then(status => setTwoStemReady(status.valid))
      .catch(() => setTwoStemReady(false));
    getLyricsModelStatus()
      .then(status => setLyricsReady(status.valid))
      .catch(() => setLyricsReady(false));
  }, []);

  const handleImport = async () => {
    try {
      setPicking(true);
      const media = await pickMedia();
      if (media) {
        onImport(media);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'The file picker could not open.';
      Alert.alert('Could not import media', message);
    } finally {
      setPicking(false);
    }
  };

  return (
    <ScrollView
      style={[layout.screen, {backgroundColor: palette.background}]}
      contentContainerStyle={layout.scrollContent}>
      <View style={styles.hero}>
        <View style={styles.brandRow}>
          <Image
            accessibilityIgnoresInvertColors
            accessibilityLabel="Vocal Remover logo"
            source={require('../images/logo.png')}
            style={styles.logo}
          />
          <View style={styles.brandText}>
            <Text style={[styles.eyebrow, {color: palette.primary}]}>ON-DEVICE AUDIO</Text>
            <Text style={[layout.title, {color: palette.text}]}>Vocal Remover</Text>
          </View>
        </View>
        <Text style={[layout.subtitle, {color: palette.muted}]}>
          Import a song from your device, inspect it safely, and prepare a local
          stem-separation job.
        </Text>
      </View>

      <View
        style={[
          layout.card,
          styles.importCard,
          {backgroundColor: palette.surface, borderColor: palette.border},
        ]}>
        <View style={[styles.note, {backgroundColor: palette.primarySoft}]}>
          <Text style={[styles.noteTitle, {color: palette.primary}]}>Your audio stays local</Text>
          <Text style={[layout.body, {color: palette.text}]}>
            The Android picker grants access only to the file you select. This
            build does not upload audio.
          </Text>
        </View>
        <AppButton
          label="Choose audio or video"
          loading={picking}
          onPress={handleImport}
          palette={palette}
        />
        <Text style={[styles.supported, {color: palette.muted}]}>
          MP3, WAV, M4A, AAC, FLAC, OGG, MP4, MOV, and MKV when supported by
          Android
        </Text>
      </View>

      <Text style={[layout.sectionTitle, styles.section, {color: palette.text}]}>
        Current build status
      </Text>
      <View
        style={[
          layout.card,
          {backgroundColor: palette.surface, borderColor: palette.border},
        ]}>
        <StatusRow
          label="Media import and share-sheet input"
          value="Ready"
          color={palette.success}
          textColor={palette.text}
        />
        <StatusRow
          label="Native media probing"
          value="Ready"
          color={palette.success}
          textColor={palette.text}
        />
        <StatusRow
          label="Stem separation runtime"
          value={twoStemReady ? '2-stem ready' : 'Download required'}
          color={twoStemReady ? palette.success : palette.warning}
          textColor={palette.text}
        />
        <StatusRow
          label="Lyrics transcription runtime"
          value={lyricsReady ? 'Ready' : 'Download required'}
          color={lyricsReady ? palette.success : palette.warning}
          textColor={palette.text}
          last
        />
      </View>
      <Text style={[styles.honesty, {color: palette.muted}]}>
        {twoStemReady && lyricsReady
          ? 'Real two-stem separation and multilingual lyric transcription are available locally. Four/six-stem modes remain hidden until equally well-licensed models are integrated.'
          : 'Install the free, open-source model packs from Models to enable local separation and lyrics.'}
      </Text>
    </ScrollView>
  );
}

function StatusRow({
  label,
  value,
  color,
  textColor,
  last = false,
}: {
  label: string;
  value: string;
  color: string;
  textColor: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.statusRow, last && styles.lastRow]}>
      <Text style={[styles.statusLabel, {color: textColor}]}>{label}</Text>
      <Text style={[styles.statusValue, {color}]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {paddingBottom: 24, paddingTop: 12},
  brandRow: {alignItems: 'center', flexDirection: 'row'},
  brandText: {flex: 1},
  logo: {borderRadius: 18, height: 72, marginRight: 14, width: 72},
  eyebrow: {fontSize: 12, fontWeight: '800', letterSpacing: 1.4, marginBottom: 7},
  importCard: {gap: 14},
  note: {borderRadius: 14, padding: 14},
  noteTitle: {fontSize: 15, fontWeight: '800', marginBottom: 4},
  supported: {fontSize: 12, lineHeight: 18, textAlign: 'center'},
  section: {marginTop: 28},
  statusRow: {
    alignItems: 'center',
    borderBottomColor: 'rgba(128,128,128,0.18)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    minHeight: 44,
  },
  lastRow: {borderBottomWidth: 0},
  statusLabel: {flex: 1, fontSize: 14},
  statusValue: {fontSize: 13, fontWeight: '800'},
  honesty: {fontSize: 12, lineHeight: 18, marginTop: 12},
});
