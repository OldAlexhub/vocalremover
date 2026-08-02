import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {AppButton} from '../components/AppButton';
import {ScreenHeader} from '../components/ScreenHeader';
import {getMetadata} from '../native/MediaTools';
import {layout} from '../theme';
import type {ImportedMedia, MediaMetadata, Palette} from '../types';
import {formatBytes, formatDuration, validateMedia} from '../utils/media';

export function ImportPreviewScreen({
  media,
  palette,
  onBack,
  onContinue,
}: {
  media: ImportedMedia;
  palette: Palette;
  onBack: () => void;
  onContinue: (media: ImportedMedia) => void;
}) {
  const [metadata, setMetadata] = useState<MediaMetadata | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let current = true;
    setMetadata(null);
    setError(null);
    getMetadata(media.uri)
      .then(value => {
        if (!current) {
          return;
        }
        const validationError = validateMedia(value);
        if (validationError) {
          setError(validationError);
        } else {
          setMetadata(value);
        }
      })
      .catch(reason => {
        if (current) {
          setError(
            reason instanceof Error
              ? reason.message
              : 'Android could not read the selected media.',
          );
        }
      });
    return () => {
      current = false;
    };
  }, [media.uri, retryKey]);

  return (
    <View style={[layout.screen, {backgroundColor: palette.background}]}>
      <ScreenHeader title="Import preview" palette={palette} onBack={onBack} />
      <ScrollView contentContainerStyle={layout.scrollContent}>
        <Text numberOfLines={3} style={[styles.fileName, {color: palette.text}]}>
          {media.name}
        </Text>
        <Text style={[styles.source, {color: palette.muted}]}>
          Read-only access granted through Android
        </Text>

        {!metadata && !error ? (
          <View style={styles.loading}>
            <ActivityIndicator color={palette.primary} size="large" />
            <Text style={[layout.body, styles.loadingText, {color: palette.muted}]}>
              Inspecting media tracks…
            </Text>
          </View>
        ) : null}

        {error ? (
          <View
            style={[
              layout.card,
              {backgroundColor: palette.surface, borderColor: palette.danger},
            ]}>
            <Text style={[styles.errorTitle, {color: palette.danger}]}>
              This file cannot be used
            </Text>
            <Text style={[layout.body, {color: palette.text}]}>{error}</Text>
            <AppButton
              label="Try again"
              onPress={() => setRetryKey(value => value + 1)}
              palette={palette}
              variant="secondary"
              style={styles.retry}
            />
          </View>
        ) : null}

        {metadata ? (
          <>
            <View
              style={[
                layout.card,
                {backgroundColor: palette.surface, borderColor: palette.border},
              ]}>
              <InfoRow label="Duration" value={formatDuration(metadata.durationMs)} palette={palette} />
              <InfoRow label="File size" value={formatBytes(metadata.sizeBytes)} palette={palette} />
              <InfoRow label="Type" value={metadata.mimeType ?? 'Unknown'} palette={palette} />
              <InfoRow
                label="Audio"
                value={
                  metadata.sampleRate > 0
                    ? `${metadata.sampleRate.toLocaleString()} Hz · ${
                        metadata.channels || 'Unknown'
                      } channel${metadata.channels === 1 ? '' : 's'}`
                    : 'Readable audio track'
                }
                palette={palette}
                last
              />
            </View>
            {metadata.hasVideo ? (
              <Text style={[styles.videoNote, {color: palette.muted}]}>
                This is a video file. A future processing engine must extract its
                audio track before separation.
              </Text>
            ) : null}
            <AppButton
              label="Choose separation options"
              onPress={() => onContinue(media)}
              palette={palette}
              style={styles.continueButton}
            />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function InfoRow({
  label,
  value,
  palette,
  last = false,
}: {
  label: string;
  value: string;
  palette: Palette;
  last?: boolean;
}) {
  return (
    <View
      style={[
        styles.infoRow,
        {borderBottomColor: palette.border},
        last && styles.lastRow,
      ]}>
      <Text style={[styles.infoLabel, {color: palette.muted}]}>{label}</Text>
      <Text style={[styles.infoValue, {color: palette.text}]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fileName: {fontSize: 24, fontWeight: '800', lineHeight: 30},
  source: {fontSize: 13, marginBottom: 26, marginTop: 6},
  loading: {alignItems: 'center', paddingVertical: 70},
  errorTitle: {fontSize: 17, fontWeight: '800', marginBottom: 8},
  retry: {marginTop: 16},
  infoRow: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 20,
    justifyContent: 'space-between',
    paddingVertical: 13,
  },
  lastRow: {borderBottomWidth: 0},
  infoLabel: {fontSize: 14},
  infoValue: {flex: 1, fontSize: 14, fontWeight: '600', textAlign: 'right'},
  loadingText: {marginTop: 14},
  videoNote: {fontSize: 13, lineHeight: 19, marginTop: 12},
  continueButton: {marginTop: 24},
});
