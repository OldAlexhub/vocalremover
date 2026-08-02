import React, {useEffect, useState} from 'react';
import {
  NativeEventEmitter,
  NativeModules,
  Platform,
  requireNativeComponent,
  StyleSheet,
  View,
  type ViewProps,
} from 'react-native';

import type {Palette} from '../types';

type PrivacyStatus = {
  consentStatus: string;
  privacyOptionsRequired: boolean;
  usingTestAds: boolean;
};

type AdsNativeModule = {
  initializeAds(): Promise<boolean>;
  getPrivacyStatus(): Promise<PrivacyStatus>;
  showPrivacyOptions(): Promise<boolean>;
  showInterstitialAtNaturalBreak(actionId: string): Promise<boolean>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
};

const adBannerGlobal = globalThis as typeof globalThis & {
  __vocalRemoverAdBanner?: React.ComponentType<ViewProps>;
};
const NativeAdBanner =
  adBannerGlobal.__vocalRemoverAdBanner ??
  requireNativeComponent<ViewProps>('AdBannerView');
adBannerGlobal.__vocalRemoverAdBanner = NativeAdBanner;

function getModule(): AdsNativeModule {
  const module = NativeModules.AdsModule as AdsNativeModule | undefined;
  if (!module) {
    throw new Error(
      Platform.OS === 'android'
        ? 'The Android advertising module is not registered. Rebuild the native app.'
        : 'Advertising is available only in the Android build.',
    );
  }
  return module;
}

export async function initializeAds(): Promise<boolean> {
  return getModule().initializeAds();
}

export async function getAdPrivacyStatus(): Promise<PrivacyStatus> {
  return getModule().getPrivacyStatus();
}

export async function showPrivacyOptions(): Promise<boolean> {
  return getModule().showPrivacyOptions();
}

export async function showInterstitialAtNaturalBreak(
  actionId: string,
): Promise<boolean> {
  return getModule().showInterstitialAtNaturalBreak(actionId);
}

export function AdBanner({
  palette,
}: {
  palette: Palette;
}) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let subscription: {remove(): void} | null = null;
    try {
      subscription = new NativeEventEmitter(getModule()).addListener(
        'bannerStateChanged',
        (event: {loaded: boolean}) => setAvailable(event.loaded),
      );
    } catch {
      setAvailable(false);
    }
    return () => subscription?.remove();
  }, []);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
        },
        available ? styles.visible : styles.collapsed,
      ]}>
      <NativeAdBanner style={styles.banner} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  visible: {height: 60},
  collapsed: {borderTopWidth: 0, height: 0},
  banner: {height: 60, width: '100%'},
});
