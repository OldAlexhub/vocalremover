import React, {useEffect, useRef, useState} from 'react';
import {Alert, PermissionsAndroid, Platform, StyleSheet, Text, View} from 'react-native';

import {AppButton} from '../components/AppButton';
import {
  cancelSeparation,
  onSeparationProgress,
  startSeparation,
} from '../native/Separation';
import {layout} from '../theme';
import type {ImportedMedia, Palette, SeparationMode, SeparationProgress, SeparationProject} from '../types';

export function ProcessingScreen({
  media,
  mode,
  palette,
  onComplete,
  onCancel,
}: {
  media: ImportedMedia;
  mode: SeparationMode;
  palette: Palette;
  onComplete: (project: SeparationProject) => void;
  onCancel: () => void;
}) {
  const started = useRef(false);
  const [progress, setProgress] = useState<SeparationProgress>({
    stage: 'verify',
    progress: 0,
    message: 'Preparing local processing',
  });
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let subscription: {remove(): void} | null = null;
    try {
      subscription = onSeparationProgress(setProgress);
    } catch {
      // startSeparation reports a useful native-module error below.
    }
    startSeparation(media.uri, media.name, mode)
      .then(onComplete)
      .catch(reason => {
        const message = reason instanceof Error ? reason.message : 'On-device separation failed.';
        setError(message);
        setCancelling(false);
      });
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      ).catch(() => {
        // Android still exposes the active foreground task when notifications are denied.
      });
    }
    return () => subscription?.remove();
  }, [media.name, media.uri, mode, onComplete]);

  const cancel = () => {
    Alert.alert(
      'Cancel separation?',
      'Partial decoded audio and incomplete stems will be removed. The original file and installed model stay untouched.',
      [
        {text: 'Keep processing', style: 'cancel'},
        {
          text: 'Cancel job',
          style: 'destructive',
          onPress: () => {
            setCancelling(true);
            cancelSeparation();
          },
        },
      ],
    );
  };

  return (
    <View style={[layout.screen, styles.screen, {backgroundColor: palette.background}]}>
      <Text style={[layout.label, {color: palette.primary}]}>LOCAL {mode.toUpperCase()} JOB</Text>
      <Text style={[layout.title, styles.title, {color: palette.text}]} numberOfLines={2}>{media.name}</Text>

      {error ? (
        <View style={[layout.card, styles.card, {backgroundColor: palette.surface, borderColor: palette.danger}]}>
          <Text style={[styles.errorTitle, {color: palette.danger}]}>Processing stopped</Text>
          <Text style={[layout.body, styles.errorMessage, {color: palette.text}]}>{error}</Text>
          <AppButton label="Back to setup" onPress={onCancel} palette={palette} variant="secondary" />
        </View>
      ) : (
        <View style={[layout.card, styles.card, {backgroundColor: palette.surface, borderColor: palette.border}]}>
          <Text style={[styles.percent, {color: palette.text}]}>{Math.round(progress.progress * 100)}%</Text>
          <Text style={[styles.message, {color: palette.muted}]}>{cancelling ? 'Stopping safely after the current native operation…' : progress.message}</Text>
          <View style={[styles.track, {backgroundColor: palette.primarySoft}]}>
            <View style={[styles.fill, {backgroundColor: palette.primary, width: `${Math.max(2, Math.round(progress.progress * 100))}%`}]} />
          </View>
          <Text style={[styles.detail, {color: palette.muted}]}>
            Audio samples never cross the JavaScript bridge. The screen may appear slow during each CPU inference segment; progress advances only after real work completes.
          </Text>
          <AppButton disabled={cancelling} label={cancelling ? 'Cancelling…' : 'Cancel processing'} onPress={cancel} palette={palette} variant="secondary" style={styles.cancel} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {justifyContent: 'center', padding: 22},
  title: {marginTop: 8},
  card: {marginTop: 28},
  percent: {fontSize: 42, fontWeight: '900'},
  message: {fontSize: 15, marginTop: 7},
  track: {borderRadius: 7, height: 14, marginTop: 22, overflow: 'hidden'},
  fill: {borderRadius: 7, height: 14},
  detail: {fontSize: 12, lineHeight: 18, marginTop: 18},
  cancel: {marginTop: 22},
  errorTitle: {fontSize: 20, fontWeight: '800'},
  errorMessage: {marginBottom: 20, marginTop: 10},
});
