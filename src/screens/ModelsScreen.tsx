import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppButton } from '../components/AppButton';
import {
  cancelModelDownload,
  deleteAdvancedModel,
  deleteEssentialModel,
  downloadAdvancedModel,
  downloadEssentialModel,
  getAdvancedModelStatus,
  getModelStatus,
  onAdvancedModelDownloadProgress,
  onModelDownloadProgress,
} from '../native/Separation';
import {
  cancelLyricsModelDownload,
  deleteLyricsModel,
  downloadLyricsModel,
  getLyricsModelStatus,
  HIGH_ACCURACY_LYRICS_MODEL_ID,
  onLyricsModelDownloadProgress,
} from '../native/Lyrics';
import { layout } from '../theme';
import { useModelBootstrapState } from '../services/ModelBootstrap';
import type { ModelDownloadProgress, ModelStatus, Palette } from '../types';
import { formatBytes } from '../utils/media';

export function ModelsScreen({ palette }: { palette: Palette }) {
  const automatic = useModelBootstrapState();
  const [status, setStatus] = useState<ModelStatus | null>(null);
  const [lyricsStatus, setLyricsStatus] = useState<ModelStatus | null>(null);
  const [advancedStatus, setAdvancedStatus] = useState<ModelStatus | null>(
    null,
  );
  const [progress, setProgress] = useState<ModelDownloadProgress | null>(null);
  const [lyricsProgress, setLyricsProgress] =
    useState<ModelDownloadProgress | null>(null);
  const [advancedProgress, setAdvancedProgress] =
    useState<ModelDownloadProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [lyricsDownloading, setLyricsDownloading] = useState(false);
  const [advancedDownloading, setAdvancedDownloading] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [separation, lyrics, advanced] = await Promise.all([
        getModelStatus(),
        getLyricsModelStatus(),
        getAdvancedModelStatus(),
      ]);
      setStatus(separation);
      setLyricsStatus(lyrics);
      setAdvancedStatus(advanced);
    } catch (error) {
      Alert.alert('Model status unavailable', errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    let subscription: { remove(): void } | null = null;
    let lyricsSubscription: { remove(): void } | null = null;
    let advancedSubscription: { remove(): void } | null = null;
    try {
      subscription = onModelDownloadProgress(setProgress);
      lyricsSubscription = onLyricsModelDownloadProgress(setLyricsProgress);
      advancedSubscription =
        onAdvancedModelDownloadProgress(setAdvancedProgress);
    } catch {
      // A clear native-module error is shown if the user starts a model action.
    }
    return () => {
      subscription?.remove();
      lyricsSubscription?.remove();
      advancedSubscription?.remove();
    };
  }, [refresh]);

  const download = async () => {
    setDownloading(true);
    setProgress(null);
    try {
      const next = await downloadEssentialModel();
      setStatus(next);
      Alert.alert(
        'Model installed',
        'The verified two-stem pack is ready for offline processing.',
      );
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
        { text: 'Keep model', style: 'cancel' },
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
        'Multilingual Whisper Small is ready for high-accuracy offline lyrics transcription.',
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
        { text: 'Keep model', style: 'cancel' },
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

  const downloadAdvanced = async () => {
    setAdvancedDownloading(true);
    setAdvancedProgress(null);
    try {
      const next = await downloadAdvancedModel();
      setAdvancedStatus(next);
      Alert.alert(
        'Advanced model installed',
        'The verified MIT-licensed Demucs model is ready for real four- and six-stem processing on supported devices.',
      );
    } catch (error) {
      Alert.alert('Advanced model installation failed', errorMessage(error));
      await refresh();
    } finally {
      setAdvancedDownloading(false);
    }
  };

  const confirmDeleteAdvanced = () => {
    Alert.alert(
      'Delete Advanced pack?',
      'This removes the local four/six-stem model. Existing projects and exported stems are not deleted.',
      [
        { text: 'Keep model', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setAdvancedStatus(await deleteAdvancedModel());
              setAdvancedProgress(null);
            } catch (error) {
              Alert.alert(
                'Could not delete Advanced model',
                errorMessage(error),
              );
            }
          },
        },
      ],
    );
  };

  const displayedStatus = automatic.separationStatus ?? status;
  const displayedLyricsStatus = automatic.lyricsStatus ?? lyricsStatus;
  const displayedProgress = automatic.separationProgress ?? progress;
  const displayedLyricsProgress = automatic.lyricsProgress ?? lyricsProgress;
  const separationActive = downloading || automatic.activePack === 'separation';
  const lyricsActive = lyricsDownloading || automatic.activePack === 'lyrics';
  const lyricsHighAccuracy =
    displayedLyricsStatus?.valid === true &&
    displayedLyricsStatus.id === HIGH_ACCURACY_LYRICS_MODEL_ID;
  const lyricsFallback =
    displayedLyricsStatus?.valid === true && !lyricsHighAccuracy;
  const currentProgress = displayedProgress?.progress ?? 0;
  const statusColor = displayedStatus?.valid
    ? palette.success
    : palette.warning;

  return (
    <ScrollView
      style={[layout.screen, { backgroundColor: palette.background }]}
      contentContainerStyle={layout.scrollContent}
    >
      <Text style={[layout.title, { color: palette.text }]}>Models</Text>
      <Text style={[layout.subtitle, { color: palette.muted }]}>
        Essential separation and Lyrics install automatically on first launch.
        The much larger Advanced pack is optional. Once installed, processing
        remains entirely on this device.
      </Text>

      {automatic.error ? (
        <View
          style={[styles.autoError, { backgroundColor: palette.primarySoft }]}
        >
          <Text style={[styles.error, { color: palette.danger }]}>
            {automatic.error}
          </Text>
          <Text style={[styles.progressText, { color: palette.muted }]}>
            Use the pack button below to retry the verified resumable download.
          </Text>
        </View>
      ) : null}

      <View
        style={[
          layout.card,
          styles.pack,
          { backgroundColor: palette.surface, borderColor: statusColor },
        ]}
      >
        <View style={styles.headingRow}>
          <View style={styles.headingText}>
            <Text style={[styles.packTitle, { color: palette.text }]}>
              Essential two-stem pack
            </Text>
            <Text style={[styles.version, { color: palette.muted }]}>
              Spleeter FP16 · Sherpa-ONNX 1.13.4
            </Text>
          </View>
          <Text style={[styles.state, { color: statusColor }]}>
            {loading
              ? 'Checking'
              : displayedStatus?.valid
              ? 'Installed'
              : displayedStatus?.installed
              ? 'Invalid'
              : 'Not installed'}
          </Text>
        </View>
        <Text
          style={[layout.body, styles.description, { color: palette.text }]}
        >
          Produces vocals and instrumental WAV files. Download:{' '}
          {formatBytes(displayedStatus?.downloadBytes ?? 35_271_738)}. Installed
          models: about 38 MB.
        </Text>

        {separationActive ? (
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
                    width: `${Math.round(currentProgress * 100)}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.progressText, { color: palette.muted }]}>
              {displayedProgress?.phase ?? 'Starting'} ·{' '}
              {formatBytes(displayedProgress?.downloadedBytes ?? 0)} of{' '}
              {formatBytes(
                displayedProgress?.totalBytes ??
                  displayedStatus?.downloadBytes ??
                  0,
              )}
            </Text>
            <AppButton
              label="Cancel download"
              onPress={cancelModelDownload}
              palette={palette}
              variant="secondary"
            />
          </View>
        ) : displayedStatus?.valid ? (
          <AppButton
            label="Delete model pack"
            onPress={confirmDelete}
            palette={palette}
            variant="secondary"
            style={styles.action}
          />
        ) : (
          <AppButton
            label={
              displayedStatus?.partialBytes
                ? `Resume download (${formatBytes(
                    displayedStatus.partialBytes,
                  )} saved)`
                : 'Download verified pack'
            }
            onPress={download}
            palette={palette}
            style={styles.action}
          />
        )}

        {displayedStatus?.error ? (
          <Text style={[styles.error, { color: palette.danger }]}>
            {displayedStatus.error}
          </Text>
        ) : null}
      </View>

      <View
        style={[
          layout.card,
          styles.pack,
          {
            backgroundColor: palette.surface,
            borderColor: displayedLyricsStatus?.valid
              ? palette.success
              : palette.warning,
          },
        ]}
      >
        <View style={styles.headingRow}>
          <View style={styles.headingText}>
            <Text style={[styles.packTitle, { color: palette.text }]}>
              Lyrics transcription pack
            </Text>
            <Text style={[styles.version, { color: palette.muted }]}>
              Whisper Small multilingual INT8 · Sherpa-ONNX 1.13.4
            </Text>
          </View>
          <Text
            style={[
              styles.state,
              {
                color: lyricsHighAccuracy ? palette.success : palette.warning,
              },
            ]}
          >
            {loading
              ? 'Checking'
              : lyricsHighAccuracy
              ? 'High accuracy'
              : lyricsFallback
              ? 'Fast fallback'
              : displayedLyricsStatus?.installed
              ? 'Invalid'
              : 'Not installed'}
          </Text>
        </View>
        <Text
          style={[layout.body, styles.description, { color: palette.text }]}
        >
          Uses a substantially stronger local recognizer for singing. Download:{' '}
          {formatBytes(displayedLyricsStatus?.downloadBytes ?? 375_485_327)}.
          Installed high-accuracy files: about 358 MB.
        </Text>
        <Text style={[styles.accuracy, { color: palette.muted }]}>
          {displayedLyricsStatus?.capabilityMessage ??
            'Select the song language manually for the best recognition.'}
        </Text>

        {lyricsActive ? (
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
                    width: `${Math.round(
                      (displayedLyricsProgress?.progress ?? 0) * 100,
                    )}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.progressText, { color: palette.muted }]}>
              {displayedLyricsProgress?.phase ?? 'Starting'} ·{' '}
              {formatBytes(displayedLyricsProgress?.downloadedBytes ?? 0)} of{' '}
              {formatBytes(
                displayedLyricsProgress?.totalBytes ??
                  displayedLyricsStatus?.downloadBytes ??
                  0,
              )}
            </Text>
            <AppButton
              label="Cancel download"
              onPress={cancelLyricsModelDownload}
              palette={palette}
              variant="secondary"
            />
          </View>
        ) : lyricsHighAccuracy ? (
          <AppButton
            label="Delete lyrics model"
            onPress={confirmDeleteLyrics}
            palette={palette}
            variant="secondary"
            style={styles.action}
          />
        ) : (
          <AppButton
            label={
              displayedLyricsStatus?.partialBytes
                ? `Resume high-accuracy download (${formatBytes(
                    displayedLyricsStatus.partialBytes,
                  )} saved)`
                : lyricsFallback
                ? 'Upgrade to high accuracy'
                : 'Download high-accuracy lyrics'
            }
            onPress={downloadLyrics}
            palette={palette}
            style={styles.action}
          />
        )}
        {displayedLyricsStatus?.error ? (
          <Text style={[styles.error, { color: palette.danger }]}>
            {displayedLyricsStatus.error}
          </Text>
        ) : null}
      </View>

      <View
        style={[
          layout.card,
          styles.pack,
          {
            backgroundColor: palette.surface,
            borderColor: advancedStatus?.valid
              ? palette.success
              : palette.warning,
          },
        ]}
      >
        <View style={styles.headingRow}>
          <View style={styles.headingText}>
            <Text style={[styles.packTitle, { color: palette.text }]}>
              Advanced four/six-stem pack
            </Text>
            <Text style={[styles.version, { color: palette.muted }]}>
              HT-Demucs 6s FP16 weights · ONNX Runtime 1.27.0
            </Text>
          </View>
          <Text
            style={[
              styles.state,
              {
                color: advancedStatus?.valid
                  ? palette.success
                  : palette.warning,
              },
            ]}
          >
            {loading
              ? 'Checking'
              : advancedStatus?.valid
              ? 'Installed'
              : advancedStatus?.installed
              ? 'Invalid'
              : 'Optional'}
          </Text>
        </View>
        <Text
          style={[layout.body, styles.description, { color: palette.text }]}
        >
          Produces vocals, drums, bass, and other; six-stem mode also separates
          guitar and piano. Download:{' '}
          {formatBytes(advancedStatus?.downloadBytes ?? 136_428_532)}.
        </Text>
        <Text style={[styles.accuracy, { color: palette.muted }]}>
          Demanding: inference uses about 1.1 GB RAM and may be slow. Six-stem
          guitar/piano accuracy varies by song. This pack is intentionally not
          downloaded automatically.
        </Text>
        {advancedStatus?.capabilityMessage ? (
          <Text
            style={[
              styles.accuracy,
              {
                color: advancedStatus.capable
                  ? palette.success
                  : palette.warning,
              },
            ]}
          >
            {advancedStatus.capabilityMessage}
          </Text>
        ) : null}

        {advancedDownloading ? (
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
                    width: `${Math.round(
                      (advancedProgress?.progress ?? 0) * 100,
                    )}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.progressText, { color: palette.muted }]}>
              {advancedProgress?.phase ?? 'Starting'} ·{' '}
              {formatBytes(advancedProgress?.downloadedBytes ?? 0)} of{' '}
              {formatBytes(
                advancedProgress?.totalBytes ??
                  advancedStatus?.downloadBytes ??
                  0,
              )}
            </Text>
            <AppButton
              label="Cancel download"
              onPress={cancelModelDownload}
              palette={palette}
              variant="secondary"
            />
          </View>
        ) : advancedStatus?.valid ? (
          <AppButton
            label="Delete Advanced model"
            onPress={confirmDeleteAdvanced}
            palette={palette}
            variant="secondary"
            style={styles.action}
          />
        ) : (
          <AppButton
            disabled={advancedStatus?.capable === false}
            label={
              advancedStatus?.partialBytes
                ? `Resume Advanced download (${formatBytes(
                    advancedStatus.partialBytes,
                  )} saved)`
                : 'Download verified Advanced pack'
            }
            onPress={downloadAdvanced}
            palette={palette}
            style={styles.action}
          />
        )}
        {advancedStatus?.error ? (
          <Text style={[styles.error, { color: palette.danger }]}>
            {advancedStatus.error}
          </Text>
        ) : null}
      </View>

      <View
        style={[
          layout.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[layout.sectionTitle, { color: palette.text }]}>
          Open-source license record
        </Text>
        <Text style={[layout.body, styles.license, { color: palette.muted }]}>
          Spleeter source and pretrained models: MIT. HT-Demucs 6s ONNX model:
          MIT. Whisper Small checkpoint: Apache-2.0. Sherpa-ONNX runtime:
          Apache-2.0. ONNX Runtime: MIT. Apache Commons Compress: Apache-2.0. No
          paid model, API, account, or cloud processing is used.
        </Text>
        <Text selectable style={[styles.checksum, { color: palette.muted }]}>
          Package SHA-256{`\n`}
          d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2
          {`\n\n`}Official Whisper Small archive SHA-256{`\n`}
          486a46afbb7ba798507190ffe02fea2dd726049af212e774537efac6afb210a6
          {`\n\n`}Advanced model SHA-256{`\n`}
          7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869
        </Text>
      </View>
    </ScrollView>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The model operation failed.';
}

const styles = StyleSheet.create({
  autoError: { borderRadius: 14, gap: 4, marginTop: 18, padding: 14 },
  pack: { marginBottom: 16, marginTop: 28 },
  headingRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 12 },
  headingText: { flex: 1 },
  packTitle: { fontSize: 19, fontWeight: '800' },
  version: { fontSize: 12, marginTop: 4 },
  state: { fontSize: 13, fontWeight: '800' },
  description: { marginTop: 14 },
  action: { marginTop: 18 },
  progressArea: { gap: 12, marginTop: 18 },
  progressTrack: { borderRadius: 5, height: 10, overflow: 'hidden' },
  progressFill: { borderRadius: 5, height: 10 },
  progressText: { fontSize: 12 },
  error: { fontSize: 13, lineHeight: 19, marginTop: 13 },
  license: { marginTop: 8 },
  accuracy: { fontSize: 12, lineHeight: 18, marginTop: 10 },
  checksum: {
    fontFamily: 'monospace',
    fontSize: 10,
    lineHeight: 15,
    marginTop: 14,
  },
});
