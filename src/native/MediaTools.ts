import {NativeModules, Platform} from 'react-native';

import type {ImportedMedia, MediaMetadata} from '../types';

type MediaToolsNativeModule = {
  pickMedia(): Promise<ImportedMedia | null>;
  consumeSharedMedia(): Promise<ImportedMedia | null>;
  getMetadata(uri: string): Promise<MediaMetadata>;
};

function getModule(): MediaToolsNativeModule {
  const module = NativeModules.MediaToolsModule as
    | MediaToolsNativeModule
    | undefined;
  if (!module) {
    throw new Error(
      Platform.OS === 'android'
        ? 'The Android media module is not registered. Rebuild the native app.'
        : 'Media import is available only in the Android build.',
    );
  }
  return module;
}

export function pickMedia(): Promise<ImportedMedia | null> {
  return getModule().pickMedia();
}

export function consumeSharedMedia(): Promise<ImportedMedia | null> {
  return getModule().consumeSharedMedia();
}

export function getMetadata(uri: string): Promise<MediaMetadata> {
  return getModule().getMetadata(uri);
}
