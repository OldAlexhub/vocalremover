import {NativeEventEmitter, NativeModules, Platform} from 'react-native';

import type {AudioExportFormat} from '../types';

type Subscription = {remove(): void};

export type StudioStem = {
  id: string;
  label: string;
  path: string;
  waveform: number[];
};

export type StemMixState = {
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
};

export type MixPreset = {
  schemaVersion: 1;
  masterVolume: number;
  speed: number;
  loopEnabled: boolean;
  loopStartMs: number;
  loopEndMs: number;
  stems: Record<string, StemMixState>;
};

export type StudioProject = {
  projectId: string;
  name: string;
  sampleRate: number;
  durationMs: number;
  stems: StudioStem[];
  preset: MixPreset;
};

export type StudioPlaybackEvent = {
  positionMs: number;
  durationMs: number;
  playing: boolean;
};

export type StudioExportProgress = {progress: number; phase: string};
export type SavedStudioExport = {uri: string; name: string};

type StudioNativeModule = {
  openProject(projectId: string): Promise<string>;
  startPlayback(projectId: string, configJson: string, startMs: number): Promise<void>;
  pausePlayback(): void;
  resumePlayback(): void;
  seekPlayback(positionMs: number): void;
  updateMix(projectId: string, configJson: string): Promise<void>;
  stopPlayback(): void;
  saveMixPreset(projectId: string, configJson: string): Promise<void>;
  exportMix(projectId: string, configJson: string, format: AudioExportFormat): Promise<SavedStudioExport | null>;
  exportAllZip(projectId: string): Promise<SavedStudioExport | null>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
};

function getModule(): StudioNativeModule {
  const module = NativeModules.StudioModule as StudioNativeModule | undefined;
  if (!module) {
    throw new Error(
      Platform.OS === 'android'
        ? 'The native Stem Studio module is not registered. Rebuild the app.'
        : 'Stem Studio is available only on Android.',
    );
  }
  return module;
}

export async function openStudioProject(projectId: string): Promise<StudioProject> {
  return JSON.parse(await getModule().openProject(projectId)) as StudioProject;
}

export const startStudioPlayback = (projectId: string, preset: MixPreset, startMs: number) =>
  getModule().startPlayback(projectId, JSON.stringify(preset), startMs);
export const pauseStudioPlayback = () => getModule().pausePlayback();
export const resumeStudioPlayback = () => getModule().resumePlayback();
export const seekStudioPlayback = (positionMs: number) => getModule().seekPlayback(positionMs);
export const updateStudioMix = (projectId: string, preset: MixPreset) =>
  getModule().updateMix(projectId, JSON.stringify(preset));
export const stopStudioPlayback = () => getModule().stopPlayback();
export const saveStudioPreset = (projectId: string, preset: MixPreset) =>
  getModule().saveMixPreset(projectId, JSON.stringify(preset));
export const exportStudioMix = (
  projectId: string,
  preset: MixPreset,
  format: AudioExportFormat,
) => getModule().exportMix(projectId, JSON.stringify(preset), format);
export const exportStudioZip = (projectId: string) => getModule().exportAllZip(projectId);

export function onStudioPlayback(listener: (event: StudioPlaybackEvent) => void): Subscription {
  return new NativeEventEmitter(getModule()).addListener('studioPlayback', listener);
}

export function onStudioError(listener: (event: {message: string}) => void): Subscription {
  return new NativeEventEmitter(getModule()).addListener('studioError', listener);
}

export function onStudioExportProgress(listener: (event: StudioExportProgress) => void): Subscription {
  return new NativeEventEmitter(getModule()).addListener('studioExportProgress', listener);
}
