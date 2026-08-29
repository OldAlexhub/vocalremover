import {NativeEventEmitter, NativeModules, Platform} from 'react-native';

import type {
  ModelDownloadProgress,
  ModelStatus,
  SeparationMode,
  SeparationProgress,
  SeparationProject,
  RecoverableSeparationJob,
  AudioExportFormat,
} from '../types';

type Subscription = {remove(): void};

type SeparationNativeModule = {
  getModelStatus(): Promise<ModelStatus>;
  getAdvancedModelStatus(): Promise<ModelStatus>;
  downloadEssentialModel(): Promise<ModelStatus>;
  downloadAdvancedModel(): Promise<ModelStatus>;
  cancelModelDownload(): void;
  deleteEssentialModel(): Promise<ModelStatus>;
  deleteAdvancedModel(): Promise<ModelStatus>;
  startTwoStem(uri: string, displayName: string): Promise<SeparationProject>;
  startSeparation(uri: string, displayName: string, mode: SeparationMode): Promise<SeparationProject>;
  cancelSeparation(): void;
  getRecoverableJob(): Promise<RecoverableSeparationJob | null>;
  discardRecoverableJob(): Promise<void>;
  listProjects(): Promise<SeparationProject[]>;
  saveStem(projectId: string, stem: StemName, format: AudioExportFormat): Promise<SavedStem | null>;
  shareStem(projectId: string, stem: StemName): Promise<void>;
  deleteProject(projectId: string): Promise<void>;
  deleteAllProjects(): Promise<number>;
  getStorageSummary(): Promise<StorageSummary>;
  clearTemporaryFiles(): Promise<number>;
  clearWaveformCache(): Promise<number>;
  resetPreferences(): Promise<void>;
  exportProjectMetadata(): Promise<SavedStem | null>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
};

export type StemName =
  | 'vocals'
  | 'instrumental'
  | 'drums'
  | 'bass'
  | 'guitar'
  | 'piano'
  | 'other';
export type SavedStem = {uri: string; name: string};
export type StorageSummary = {
  projectsBytes: number;
  modelsBytes: number;
  temporaryBytes: number;
  waveformBytes: number;
  projectCount: number;
};

function getModule(): SeparationNativeModule {
  const module = NativeModules.SeparationModule as
    | SeparationNativeModule
    | undefined;
  if (!module) {
    throw new Error(
      Platform.OS === 'android'
        ? 'The Android separation module is not registered. Rebuild the native app.'
        : 'On-device separation is available only in the Android build.',
    );
  }
  return module;
}

export async function getModelStatus(): Promise<ModelStatus> {
  return getModule().getModelStatus();
}

export async function getAdvancedModelStatus(): Promise<ModelStatus> {
  return getModule().getAdvancedModelStatus();
}

export async function downloadEssentialModel(): Promise<ModelStatus> {
  return getModule().downloadEssentialModel();
}

export async function downloadAdvancedModel(): Promise<ModelStatus> {
  return getModule().downloadAdvancedModel();
}

export function cancelModelDownload(): void {
  getModule().cancelModelDownload();
}

export async function deleteEssentialModel(): Promise<ModelStatus> {
  return getModule().deleteEssentialModel();
}

export async function deleteAdvancedModel(): Promise<ModelStatus> {
  return getModule().deleteAdvancedModel();
}

export async function startTwoStem(
  uri: string,
  displayName: string,
): Promise<SeparationProject> {
  return getModule().startTwoStem(uri, displayName);
}

export async function startSeparation(
  uri: string,
  displayName: string,
  mode: SeparationMode,
): Promise<SeparationProject> {
  return getModule().startSeparation(uri, displayName, mode);
}

export function cancelSeparation(): void {
  getModule().cancelSeparation();
}

export const getRecoverableJob = (): Promise<RecoverableSeparationJob | null> =>
  getModule().getRecoverableJob();

export const discardRecoverableJob = (): Promise<void> =>
  getModule().discardRecoverableJob();

export async function listProjects(): Promise<SeparationProject[]> {
  return getModule().listProjects();
}

export async function saveStem(
  projectId: string,
  stem: StemName,
  format: AudioExportFormat,
): Promise<SavedStem | null> {
  return getModule().saveStem(projectId, stem, format);
}

export async function shareStem(
  projectId: string,
  stem: StemName,
): Promise<void> {
  return getModule().shareStem(projectId, stem);
}

export const deleteProject = (projectId: string): Promise<void> =>
  getModule().deleteProject(projectId);
export const deleteAllProjects = (): Promise<number> =>
  getModule().deleteAllProjects();
export const getStorageSummary = (): Promise<StorageSummary> =>
  getModule().getStorageSummary();
export const clearTemporaryFiles = (): Promise<number> =>
  getModule().clearTemporaryFiles();
export const clearWaveformCache = (): Promise<number> =>
  getModule().clearWaveformCache();
export const resetPreferences = (): Promise<void> =>
  getModule().resetPreferences();
export const exportProjectMetadata = (): Promise<SavedStem | null> =>
  getModule().exportProjectMetadata();

export function onModelDownloadProgress(
  listener: (event: ModelDownloadProgress) => void,
): Subscription {
  return new NativeEventEmitter(getModule()).addListener(
    'modelDownloadProgress',
    listener,
  );
}

export function onAdvancedModelDownloadProgress(
  listener: (event: ModelDownloadProgress) => void,
): Subscription {
  return new NativeEventEmitter(getModule()).addListener(
    'advancedModelDownloadProgress',
    listener,
  );
}

export function onSeparationProgress(
  listener: (event: SeparationProgress) => void,
): Subscription {
  return new NativeEventEmitter(getModule()).addListener(
    'separationProgress',
    listener,
  );
}
