import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '../components/AppButton';
import { getAdPrivacyStatus, showPrivacyOptions } from '../native/Ads';
import {
  clearTemporaryFiles,
  clearWaveformCache,
  deleteAllProjects,
  exportProjectMetadata,
  getStorageSummary,
  resetPreferences,
  type StorageSummary,
} from '../native/Separation';
import { layout } from '../theme';
import type { Palette } from '../types';
import { formatBytes } from '../utils/media';

type Sheet = 'privacy' | 'notices' | 'status' | null;

const CONTENT = {
  privacy: {
    title: 'Privacy summary',
    paragraphs: [
      'Vocal Remover reads only media that you select with Android’s system picker or share sheet.',
      'Separation, language detection, and lyric transcription run on the device. Selected audio and generated lyrics are not uploaded to an Old Alex Hub server.',
      'Google Mobile Ads, UMP, and Firebase Analytics may process device, consent, advertising, app-interaction, diagnostic, and monetization information. No custom analytics event contains selected media, filenames, stems, lyrics, or local project identifiers.',
      'Delete individual projects in Projects, model packs in Models, or all local projects here. Android Settings can clear all private app data. Exports outside the app are not removed.',
    ],
  },
  notices: {
    title: 'Third-party notices',
    paragraphs: [
      'The executable uses React Native, React, react-native-safe-area-context, Sherpa-ONNX, ONNX Runtime, Apache Commons Compress, Google Mobile Ads, Google UMP, and Google Analytics for Firebase.',
      'The downloadable Spleeter and HT-Demucs models are MIT-licensed. The multilingual Whisper Small checkpoint is Apache-2.0. Only free/open-source model weights are used; FFmpeg is not included.',
      'See THIRD_PARTY_NOTICES.md in the project and release documentation for versions, immutable sources, checksums, and notices.',
    ],
  },
  status: {
    title: 'Release status',
    paragraphs: [
      'Version 1.2.0 adds the high-accuracy Whisper Small lyrics pack, vocal-aware audio conditioning and chunking, stronger hallucination cleanup, crash-safe synchronized Stem Studio mixing, improved lyric timing tools, and WAV/M4A/ZIP output.',
      'Emulator-verified: automatic Essential/Lyrics installation, picker/share input, native two-stem inference, project persistence, Whisper timestamps, lyric exports, UMP initialization, test banners, and capped test interstitials. The Advanced path compiles against ONNX Runtime 1.27.0; its high-memory physical-device test is still required.',
      'Public release gates remain: capable-device Advanced/mixer/M4A QA, MP3/FLAC export if still required, broader automated coverage, final screenshots, and production AdMob/UMP/Firebase/Play Console verification.',
    ],
  },
};

export function SettingsScreen({ palette }: { palette: Palette }) {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const insets = useSafeAreaInsets();

  const refreshStorage = useCallback(() => {
    getStorageSummary()
      .then(setStorage)
      .catch(() => setStorage(null));
  }, []);

  useEffect(refreshStorage, [refreshStorage]);

  const openPrivacyChoices = async () => {
    try {
      const status = await getAdPrivacyStatus();
      if (!status.privacyOptionsRequired) {
        Alert.alert(
          'Privacy choices',
          'Google UMP does not currently require a privacy-options form for this device or region.',
        );
        return;
      }
      await showPrivacyOptions();
    } catch (error) {
      Alert.alert('Privacy choices unavailable', errorMessage(error));
    }
  };

  const exportMetadata = async () => {
    setBusy('metadata');
    try {
      const result = await exportProjectMetadata();
      if (result) {
        Alert.alert(
          'Metadata exported',
          'A JSON copy of project metadata was saved. Audio was not included.',
        );
      }
    } catch (error) {
      Alert.alert('Could not export metadata', errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const confirmClearWaveforms = () => {
    Alert.alert(
      'Clear waveform cache?',
      'Cached waveform data will be removed and regenerated when needed. Projects, audio, lyrics, models, and exports remain untouched.',
      [
        { text: 'Keep cache', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            setBusy('waveforms');
            try {
              const bytes = await clearWaveformCache();
              Alert.alert(
                'Waveform cache cleared',
                `${formatStorageBytes(bytes)} removed.`,
              );
              refreshStorage();
            } catch (error) {
              Alert.alert('Could not clear waveforms', errorMessage(error));
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const confirmClearTemporary = () => {
    Alert.alert(
      'Clear temporary exports?',
      'Temporary WAV, M4A, and ZIP export files will be removed. Saved exports, source media, projects, model packs, and resumable model downloads remain untouched.',
      [
        { text: 'Keep files', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            setBusy('temporary');
            try {
              const bytes = await clearTemporaryFiles();
              Alert.alert(
                'Temporary files cleared',
                `${formatStorageBytes(bytes)} removed.`,
              );
              refreshStorage();
            } catch (error) {
              Alert.alert(
                'Could not clear temporary files',
                errorMessage(error),
              );
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const confirmDeleteAll = () => {
    Alert.alert(
      'Delete all local projects?',
      `This permanently removes ${
        storage?.projectCount ?? 'all'
      } app-private projects, stems, lyrics, waveforms, and mix presets. Original source media and files exported outside the app are not deleted.`,
      [
        { text: 'Keep projects', style: 'cancel' },
        {
          text: 'Delete all',
          style: 'destructive',
          onPress: async () => {
            setBusy('projects');
            try {
              const count = await deleteAllProjects();
              Alert.alert(
                'Projects deleted',
                `${count} local project${count === 1 ? '' : 's'} removed.`,
              );
              refreshStorage();
            } catch (error) {
              Alert.alert('Could not delete projects', errorMessage(error));
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const confirmResetPreferences = () => {
    Alert.alert(
      'Reset app preferences?',
      'Local app preferences and ad frequency-cap timestamps will be reset. Projects, models, exports, and Google UMP privacy choices are not deleted.',
      [
        { text: 'Keep preferences', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            setBusy('preferences');
            try {
              await resetPreferences();
              Alert.alert(
                'Preferences reset',
                'Local app preferences were restored to defaults.',
              );
            } catch (error) {
              Alert.alert('Could not reset preferences', errorMessage(error));
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  return (
    <>
      <ScrollView
        style={[layout.screen, { backgroundColor: palette.background }]}
        contentContainerStyle={layout.scrollContent}
      >
        <Text style={[layout.title, { color: palette.text }]}>Settings</Text>
        <Text style={[layout.subtitle, { color: palette.muted }]}>
          Privacy, local storage, data controls, and build information.
        </Text>

        <View
          style={[
            layout.card,
            styles.storage,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[layout.sectionTitle, { color: palette.text }]}>
            Local storage
          </Text>
          <Text style={[styles.storageLine, { color: palette.muted }]}>
            Projects:{' '}
            {storage
              ? `${storage.projectCount} · ${formatStorageBytes(
                  storage.projectsBytes,
                )}`
              : 'Checking…'}
          </Text>
          <Text style={[styles.storageLine, { color: palette.muted }]}>
            Models:{' '}
            {storage ? formatStorageBytes(storage.modelsBytes) : 'Checking…'}
          </Text>
          <Text style={[styles.storageLine, { color: palette.muted }]}>
            Temporary + waveforms:{' '}
            {storage
              ? formatStorageBytes(
                  storage.temporaryBytes + storage.waveformBytes,
                )
              : 'Checking…'}
          </Text>
        </View>

        <View
          style={[
            styles.list,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <SettingsRow
            label="Ad privacy choices"
            onPress={openPrivacyChoices}
            palette={palette}
          />
          <SettingsRow
            label={
              busy === 'metadata'
                ? 'Preparing metadata…'
                : 'Export project metadata JSON'
            }
            disabled={busy !== null}
            onPress={exportMetadata}
            palette={palette}
          />
          <SettingsRow
            label={
              busy === 'waveforms'
                ? 'Clearing waveforms…'
                : 'Clear waveform cache'
            }
            disabled={busy !== null}
            onPress={confirmClearWaveforms}
            palette={palette}
          />
          <SettingsRow
            label={
              busy === 'temporary'
                ? 'Clearing temporary files…'
                : 'Clear temporary files'
            }
            disabled={busy !== null}
            onPress={confirmClearTemporary}
            palette={palette}
          />
          <SettingsRow
            label={
              busy === 'projects' ? 'Deleting projects…' : 'Delete all projects'
            }
            danger
            disabled={busy !== null || storage?.projectCount === 0}
            onPress={confirmDeleteAll}
            palette={palette}
          />
          <SettingsRow
            label={
              busy === 'preferences'
                ? 'Resetting preferences…'
                : 'Reset app preferences'
            }
            danger
            disabled={busy !== null}
            onPress={confirmResetPreferences}
            palette={palette}
          />
          <SettingsRow
            label="Privacy summary"
            onPress={() => setSheet('privacy')}
            palette={palette}
          />
          <SettingsRow
            label="Third-party notices"
            onPress={() => setSheet('notices')}
            palette={palette}
          />
          <SettingsRow
            label="Release readiness"
            onPress={() => setSheet('status')}
            palette={palette}
            last
          />
        </View>
        <View style={styles.versionRow}>
          <Text style={[styles.versionLabel, { color: palette.muted }]}>
            Vocal Remover
          </Text>
          <Text style={[styles.versionValue, { color: palette.text }]}>
            1.2.0 · version code 5
          </Text>
        </View>
      </ScrollView>

      <Modal
        animationType="slide"
        onRequestClose={() => setSheet(null)}
        transparent
        visible={sheet !== null}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                paddingBottom: Math.max(insets.bottom, 18),
              },
            ]}
          >
            {sheet ? (
              <>
                <Text style={[styles.sheetTitle, { color: palette.text }]}>
                  {CONTENT[sheet].title}
                </Text>
                {CONTENT[sheet].paragraphs.map(paragraph => (
                  <Text
                    key={paragraph}
                    style={[
                      layout.body,
                      styles.paragraph,
                      { color: palette.muted },
                    ]}
                  >
                    {paragraph}
                  </Text>
                ))}
                <AppButton
                  label="Done"
                  onPress={() => setSheet(null)}
                  palette={palette}
                  style={styles.done}
                />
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
  disabled = false,
  danger = false,
}: {
  label: string;
  onPress: () => void;
  palette: Palette;
  last?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.row,
        { borderBottomColor: palette.border },
        last && styles.lastRow,
      ]}
    >
      <Text
        style={[
          styles.rowLabel,
          {
            color: danger
              ? palette.danger
              : disabled
              ? palette.muted
              : palette.text,
          },
        ]}
      >
        {label}
      </Text>
      <Text style={[styles.chevron, { color: palette.muted }]}>›</Text>
    </TouchableOpacity>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'The Android data action failed.';
}

function formatStorageBytes(bytes: number): string {
  return bytes === 0 ? '0 B' : formatBytes(bytes);
}

const styles = StyleSheet.create({
  storage: { marginTop: 24 },
  storageLine: { fontSize: 13, lineHeight: 20, marginTop: 5 },
  list: { borderRadius: 18, borderWidth: 1, marginTop: 18, overflow: 'hidden' },
  row: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    minHeight: 58,
    paddingHorizontal: 17,
  },
  lastRow: { borderBottomWidth: 0 },
  rowLabel: { flex: 1, fontSize: 16, fontWeight: '600' },
  chevron: { fontSize: 26 },
  versionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 24,
  },
  versionLabel: { fontSize: 13 },
  versionValue: { fontSize: 13, fontWeight: '700' },
  modalBackdrop: {
    backgroundColor: 'rgba(0,0,0,0.48)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: '82%',
    padding: 22,
  },
  sheetTitle: { fontSize: 24, fontWeight: '800', marginBottom: 14 },
  paragraph: { marginBottom: 12 },
  done: { marginTop: 8 },
});
