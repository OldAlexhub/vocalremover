import React, {useState} from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {AppButton} from '../components/AppButton';
import {getAdPrivacyStatus, showPrivacyOptions} from '../native/Ads';
import {layout} from '../theme';
import type {Palette} from '../types';

type Sheet = 'privacy' | 'notices' | 'status' | null;

const CONTENT = {
  privacy: {
    title: 'Privacy summary',
    paragraphs: [
      'This development build reads only media that you select with Android’s system picker or share sheet.',
      'Separation, language detection, and lyric transcription run on the device. Selected audio and generated lyrics are not uploaded to an Old Alex Hub server.',
      'Google Mobile Ads and UMP may process device, consent, and advertising information. Model downloads come from checksum-verified static GitHub release files.',
      'Android may retain a read grant for selected content. Remove the app to clear private projects, models, preferences, and grants.',
    ],
  },
  notices: {
    title: 'Third-party notices',
    paragraphs: [
      'The executable uses React Native, React, react-native-safe-area-context, Sherpa-ONNX, ONNX Runtime, Apache Commons Compress, Google Mobile Ads, and Google UMP.',
      'The downloadable Spleeter model is MIT-licensed. The multilingual Whisper Tiny checkpoint is Apache-2.0. Only free/open-source model weights are used; FFmpeg is not included.',
      'See THIRD_PARTY_NOTICES.md in the project for the maintained notice list.',
    ],
  },
  status: {
    title: 'Release status',
    paragraphs: [
      'Version 0.1.0 is an engineering recovery build, not a Google Play release candidate.',
      'Emulator-verified: picker/share input, model checksum installation, native segmented two-stem inference, project persistence, multilingual Whisper transcription with real timestamps, lyrics editing/exports, UMP initialization, test banners, and capped test interstitial preload.',
      'Still blocked for release: four/six-stem inference, synchronized mixer/custom mix export, all requested audio and ZIP formats, foreground recovery, full storage management, signed release testing, production consent-message configuration, and production ad serving verification.',
    ],
  },
};

export function SettingsScreen({palette}: {palette: Palette}) {
  const [sheet, setSheet] = useState<Sheet>(null);
  const insets = useSafeAreaInsets();

  const openPrivacyChoices = async () => {
    try {
      const status = await getAdPrivacyStatus();
      if (!status.privacyOptionsRequired) {
        Alert.alert('Privacy choices', 'Google UMP does not currently require a privacy-options form for this device or region.');
        return;
      }
      await showPrivacyOptions();
    } catch (error) {
      Alert.alert('Privacy choices unavailable', error instanceof Error ? error.message : 'The consent form could not open.');
    }
  };

  return (
    <>
      <ScrollView
        style={[layout.screen, {backgroundColor: palette.background}]}
        contentContainerStyle={layout.scrollContent}>
        <Text style={[layout.title, {color: palette.text}]}>Settings</Text>
        <Text style={[layout.subtitle, {color: palette.muted}]}>
          Privacy, notices, and build information.
        </Text>
        <View
          style={[
            styles.list,
            {backgroundColor: palette.surface, borderColor: palette.border},
          ]}>
          <SettingsRow label="Ad privacy choices" onPress={openPrivacyChoices} palette={palette} />
          <SettingsRow label="Privacy summary" onPress={() => setSheet('privacy')} palette={palette} />
          <SettingsRow label="Third-party notices" onPress={() => setSheet('notices')} palette={palette} />
          <SettingsRow label="Release readiness" onPress={() => setSheet('status')} palette={palette} last />
        </View>
        <View style={styles.versionRow}>
          <Text style={[styles.versionLabel, {color: palette.muted}]}>Vocal Remover</Text>
          <Text style={[styles.versionValue, {color: palette.text}]}>0.1.0 recovery build</Text>
        </View>
      </ScrollView>

      <Modal
        animationType="slide"
        onRequestClose={() => setSheet(null)}
        transparent
        visible={sheet !== null}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                paddingBottom: Math.max(insets.bottom, 18),
              },
            ]}>
            {sheet ? (
              <>
                <Text style={[styles.sheetTitle, {color: palette.text}]}>
                  {CONTENT[sheet].title}
                </Text>
                {CONTENT[sheet].paragraphs.map(paragraph => (
                  <Text key={paragraph} style={[layout.body, styles.paragraph, {color: palette.muted}]}>
                    {paragraph}
                  </Text>
                ))}
                <AppButton label="Done" onPress={() => setSheet(null)} palette={palette} style={styles.done} />
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </>
  );
}

function SettingsRow({
  label,
  onPress,
  palette,
  last = false,
}: {
  label: string;
  onPress: () => void;
  palette: Palette;
  last?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={[
        styles.row,
        {borderBottomColor: palette.border},
        last && styles.lastRow,
      ]}>
      <Text style={[styles.rowLabel, {color: palette.text}]}>{label}</Text>
      <Text style={[styles.chevron, {color: palette.muted}]}>›</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  list: {borderRadius: 18, borderWidth: 1, marginTop: 28, overflow: 'hidden'},
  row: {alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', minHeight: 58, paddingHorizontal: 17},
  lastRow: {borderBottomWidth: 0},
  rowLabel: {flex: 1, fontSize: 16, fontWeight: '600'},
  chevron: {fontSize: 26},
  versionRow: {alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 24},
  versionLabel: {fontSize: 13},
  versionValue: {fontSize: 13, fontWeight: '700'},
  modalBackdrop: {backgroundColor: 'rgba(0,0,0,0.48)', flex: 1, justifyContent: 'flex-end'},
  sheet: {borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, maxHeight: '82%', padding: 22},
  sheetTitle: {fontSize: 24, fontWeight: '800', marginBottom: 14},
  paragraph: {marginBottom: 12},
  done: {marginTop: 8},
});
