import React, {useCallback, useEffect, useState} from 'react';
import {Alert, ScrollView, StyleSheet, Text, View} from 'react-native';

import {AppButton} from '../components/AppButton';
import {
  cancelModelDownload,
  deleteEssentialModel,
  downloadEssentialModel,
  getModelStatus,
  onModelDownloadProgress,
} from '../native/Separation';
import {
  cancelLyricsModelDownload,
  deleteLyricsModel,
  downloadLyricsModel,
  getLyricsModelStatus,
  onLyricsModelDownloadProgress,
} from '../native/Lyrics';
import {layout} from '../theme';
import type {ModelDownloadProgress, ModelStatus, Palette} from '../types';
import {formatBytes} from '../utils/media';

export function ModelsScreen({palette}: {palette: Palette}) {
  const [status, setStatus] = useState<ModelStatus | null>(null);
  const [lyricsStatus, setLyricsStatus] = useState<ModelStatus | null>(null);
  const [progress, setProgress] = useState<ModelDownloadProgress | null>(null);
  const [lyricsProgress, setLyricsProgress] =
    useState<ModelDownloadProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [lyricsDownloading, setLyricsDownloading] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [separation, lyrics] = await Promise.all([
        getModelStatus(),
        getLyricsModelStatus(),
      ]);
      setStatus(separation);
      setLyricsStatus(lyrics);
    } catch (error) {
      Alert.alert('Model status unavailable', errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    let subscription: {remove(): void} | null = null;
    let lyricsSubscription: {remove(): void} | null = null;
    try {
      subscription = onModelDownloadProgress(setProgress);
      lyricsSubscription = onLyricsModelDownloadProgress(setLyricsProgress);
    } catch {
      // A clear native-module error is shown if the user starts a model action.
    }
    return () => {
      subscription?.remove();
      lyricsSubscription?.remove();
    };
  }, [refresh]);

  const download = async () => {
    setDownloading(true);
    setProgress(null);
    try {
      const next = await downloadEssentialModel();
      setStatus(next);
      Alert.alert('Model installed', 'The verified two-stem pack is ready for offline processing.');
    } catch (error) {
      Alert.alert('Model installation failed', errorMessage(error));
      await refresh();
    } finally {
      setDownloading(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete Essential pack?',
      'This removes the local model files. Existing WAV stems are not deleted, but new separation jobs will be unavailable.',
      [
        {text: 'Keep model', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setStatus(await deleteEssentialModel());
              setProgress(null);
            } catch (error) {
              Alert.alert('Could not delete model', errorMessage(error));
            }
          },
        },
      ],
    );
  };

  const downloadLyrics = async () => {
    setLyricsDownloading(true);
    setLyricsProgress(null);
    try {
      const next = await downloadLyricsModel();
      setLyricsStatus(next);
      Alert.alert(
        'Lyrics model installed',
        'Multilingual Whisper Tiny is ready for offline language detection and transcription.',
      );
    } catch (error) {
      Alert.alert('Lyrics model installation failed', errorMessage(error));
      await refresh();
    } finally {
      setLyricsDownloading(false);
    }
  };

  const confirmDeleteLyrics = () => {
    Alert.alert(
      'Delete Lyrics pack?',
      'This removes the local Whisper files. Saved and exported lyrics remain available.',
      [
        {text: 'Keep model', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setLyricsStatus(await deleteLyricsModel());
              setLyricsProgress(null);
            } catch (error) {
              Alert.alert('Could not delete lyrics model', errorMessage(error));
            }
          },
        },
      ],
    );
  };

  const currentProgress = progress?.progress ?? 0;
  const statusColor = status?.valid ? palette.success : palette.warning;

  return (
    <ScrollView
      style={[layout.screen, {backgroundColor: palette.background}]}
      contentContainerStyle={layout.scrollContent}>
      <Text style={[layout.title, {color: palette.text}]}>Models</Text>
      <Text style={[layout.subtitle, {color: palette.muted}]}>
        Download once, then separate audio entirely on this device.
      </Text>

      <View
        style={[
          layout.card,
          styles.pack,
          {backgroundColor: palette.surface, borderColor: statusColor},
        ]}>
        <View style={styles.headingRow}>
          <View style={styles.headingText}>
            <Text style={[styles.packTitle, {color: palette.text}]}>Essential two-stem pack</Text>
            <Text style={[styles.version, {color: palette.muted}]}>Spleeter FP16 · Sherpa-ONNX 1.13.4</Text>
          </View>
          <Text style={[styles.state, {color: statusColor}]}>
            {loading ? 'Checking' : status?.valid ? 'Installed' : status?.installed ? 'Invalid' : 'Not installed'}
          </Text>
        </View>
        <Text style={[layout.body, styles.description, {color: palette.text}]}>
          Produces vocals and instrumental WAV files. Download: {formatBytes(status?.downloadBytes ?? 35_271_738)}. Installed models: about 38 MB.
        </Text>

        {downloading ? (
          <View style={styles.progressArea}>
            <View style={[styles.progressTrack, {backgroundColor: palette.primarySoft}]}>
              <View style={[styles.progressFill, {backgroundColor: palette.primary, width: `${Math.round(currentProgress * 100)}%`}]} />
            </View>
            <Text style={[styles.progressText, {color: palette.muted}]}>
              {progress?.phase ?? 'Starting'} · {formatBytes(progress?.downloadedBytes ?? 0)} of {formatBytes(progress?.totalBytes ?? status?.downloadBytes ?? 0)}
            </Text>
            <AppButton label="Cancel download" onPress={cancelModelDownload} palette={palette} variant="secondary" />
          </View>
        ) : status?.valid ? (
          <AppButton label="Delete model pack" onPress={confirmDelete} palette={palette} variant="secondary" style={styles.action} />
        ) : (
          <AppButton
            label={status?.partialBytes ? `Resume download (${formatBytes(status.partialBytes)} saved)` : 'Download verified pack'}
            onPress={download}
            palette={palette}
            style={styles.action}
          />
        )}

        {status?.error ? <Text style={[styles.error, {color: palette.danger}]}>{status.error}</Text> : null}
      </View>

      <View
        style={[
          layout.card,
          styles.pack,
          {
            backgroundColor: palette.surface,
            borderColor: lyricsStatus?.valid
              ? palette.success
              : palette.warning,
          },
        ]}>
        <View style={styles.headingRow}>
          <View style={styles.headingText}>
            <Text style={[styles.packTitle, {color: palette.text}]}>Lyrics transcription pack</Text>
            <Text style={[styles.version, {color: palette.muted}]}>Whisper Tiny multilingual INT8 · Sherpa-ONNX 1.13.4</Text>
          </View>
          <Text
            style={[
              styles.state,
              {
                color: lyricsStatus?.valid
                  ? palette.success
                  : palette.warning,
              },
            ]}>
            {loading
              ? 'Checking'
              : lyricsStatus?.valid
                ? 'Installed'
                : lyricsStatus?.installed
                  ? 'Invalid'
                  : 'Not installed'}
          </Text>
        </View>
        <Text style={[layout.body, styles.description, {color: palette.text}]}>
          Detects the vocal language and generates editable timestamped lyrics locally. Download: {formatBytes(lyricsStatus?.downloadBytes ?? 116_204_861)}. Installed files: about 99 MB.
        </Text>
        <Text style={[styles.accuracy, {color: palette.muted}]}>
          Singing is harder than speech. Accuracy varies with vocal clarity, effects, harmonies, pronunciation, and language; correction may be needed.
        </Text>

        {lyricsDownloading ? (
          <View style={styles.progressArea}>
            <View style={[styles.progressTrack, {backgroundColor: palette.primarySoft}]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: palette.primary,
                    width: `${Math.round((lyricsProgress?.progress ?? 0) * 100)}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.progressText, {color: palette.muted}]}>
              {lyricsProgress?.phase ?? 'Starting'} · {formatBytes(lyricsProgress?.downloadedBytes ?? 0)} of {formatBytes(lyricsProgress?.totalBytes ?? lyricsStatus?.downloadBytes ?? 0)}
            </Text>
            <AppButton label="Cancel download" onPress={cancelLyricsModelDownload} palette={palette} variant="secondary" />
          </View>
        ) : lyricsStatus?.valid ? (
          <AppButton label="Delete lyrics model" onPress={confirmDeleteLyrics} palette={palette} variant="secondary" style={styles.action} />
        ) : (
          <AppButton
            label={lyricsStatus?.partialBytes ? `Resume download (${formatBytes(lyricsStatus.partialBytes)} saved)` : 'Download lyrics pack'}
            onPress={downloadLyrics}
            palette={palette}
            style={styles.action}
          />
        )}
        {lyricsStatus?.error ? <Text style={[styles.error, {color: palette.danger}]}>{lyricsStatus.error}</Text> : null}
      </View>

      <View style={[layout.card, {backgroundColor: palette.surface, borderColor: palette.border}]}>
        <Text style={[layout.sectionTitle, {color: palette.text}]}>Open-source license record</Text>
        <Text style={[layout.body, styles.license, {color: palette.muted}]}>
          Spleeter source and pretrained models: MIT. Whisper Tiny checkpoint: Apache-2.0. Sherpa-ONNX runtime: Apache-2.0. ONNX Runtime: MIT. Apache Commons Compress: Apache-2.0. No paid model, API, account, or cloud processing is used.
        </Text>
        <Text selectable style={[styles.checksum, {color: palette.muted}]}>
          Package SHA-256{`\n`}d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2
          {`\n\n`}Lyrics package SHA-256{`\n`}c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1
        </Text>
      </View>
    </ScrollView>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The model operation failed.';
}

const styles = StyleSheet.create({
  pack: {marginBottom: 16, marginTop: 28},
  headingRow: {alignItems: 'flex-start', flexDirection: 'row', gap: 12},
  headingText: {flex: 1},
  packTitle: {fontSize: 19, fontWeight: '800'},
  version: {fontSize: 12, marginTop: 4},
  state: {fontSize: 13, fontWeight: '800'},
  description: {marginTop: 14},
  action: {marginTop: 18},
  progressArea: {gap: 12, marginTop: 18},
  progressTrack: {borderRadius: 5, height: 10, overflow: 'hidden'},
  progressFill: {borderRadius: 5, height: 10},
  progressText: {fontSize: 12},
  error: {fontSize: 13, lineHeight: 19, marginTop: 13},
  license: {marginTop: 8},
  accuracy: {fontSize: 12, lineHeight: 18, marginTop: 10},
  checksum: {fontFamily: 'monospace', fontSize: 10, lineHeight: 15, marginTop: 14},
});
