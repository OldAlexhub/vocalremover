import {NativeEventEmitter, NativeModules, Platform} from 'react-native';

import type {
  ModelDownloadProgress,
  ModelStatus,
  SeparationProgress,
  SeparationProject,
} from '../types';

type Subscription = {remove(): void};

type SeparationNativeModule = {
  getModelStatus(): Promise<ModelStatus>;
  downloadEssentialModel(): Promise<ModelStatus>;
  cancelModelDownload(): void;
  deleteEssentialModel(): Promise<ModelStatus>;
  startTwoStem(uri: string, displayName: string): Promise<SeparationProject>;
  cancelSeparation(): void;
  listProjects(): Promise<SeparationProject[]>;
  saveStem(projectId: string, stem: StemName): Promise<SavedStem | null>;
  shareStem(projectId: string, stem: StemName): Promise<void>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
};

export type StemName = 'vocals' | 'instrumental';
export type SavedStem = {uri: string; name: string};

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

export async function downloadEssentialModel(): Promise<ModelStatus> {
  return getModule().downloadEssentialModel();
}

export function cancelModelDownload(): void {
  getModule().cancelModelDownload();
}

export async function deleteEssentialModel(): Promise<ModelStatus> {
  return getModule().deleteEssentialModel();
}

export async function startTwoStem(
  uri: string,
  displayName: string,
): Promise<SeparationProject> {
  return getModule().startTwoStem(uri, displayName);
}

export function cancelSeparation(): void {
  getModule().cancelSeparation();
}

export async function listProjects(): Promise<SeparationProject[]> {
  return getModule().listProjects();
}

export async function saveStem(
  projectId: string,
  stem: StemName,
): Promise<SavedStem | null> {
  return getModule().saveStem(projectId, stem);
}

export async function shareStem(
  projectId: string,
  stem: StemName,
): Promise<void> {
  return getModule().shareStem(projectId, stem);
}

export function onModelDownloadProgress(
  listener: (event: ModelDownloadProgress) => void,
): Subscription {
  return new NativeEventEmitter(getModule()).addListener(
    'modelDownloadProgress',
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
