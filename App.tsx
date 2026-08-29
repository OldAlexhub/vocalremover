import React, {useCallback, useEffect, useState} from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useColorScheme,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import {HomeScreen} from './src/screens/HomeScreen';
import {TabIcon} from './src/components/TabIcon';
import {ImportPreviewScreen} from './src/screens/ImportPreviewScreen';
import {ModelsScreen} from './src/screens/ModelsScreen';
import {LyricsEditorScreen} from './src/screens/LyricsEditorScreen';
import {ProjectsScreen} from './src/screens/ProjectsScreen';
import {ProcessingScreen} from './src/screens/ProcessingScreen';
import {ResultScreen} from './src/screens/ResultScreen';
import {SeparationSetupScreen} from './src/screens/SeparationSetupScreen';
import {SettingsScreen} from './src/screens/SettingsScreen';
import {StemStudioScreen} from './src/screens/StemStudioScreen';
import {consumeSharedMedia} from './src/native/MediaTools';
import {
  AdBanner,
  initializeAds,
  showInterstitialAtNaturalBreak,
} from './src/native/Ads';
import {colors} from './src/theme';
import {startAutomaticModelInstall} from './src/services/ModelBootstrap';
import {
  discardRecoverableJob,
  getRecoverableJob,
} from './src/native/Separation';
import type {ImportedMedia, SeparationMode, SeparationProject, TabName} from './src/types';

type Route =
  | {name: 'tabs'}
  | {name: 'preview'; media: ImportedMedia}
  | {name: 'setup'; media: ImportedMedia}
  | {name: 'processing'; media: ImportedMedia; mode: SeparationMode}
  | {name: 'result'; project: SeparationProject}
  | {name: 'studio'; project: SeparationProject}
  | {name: 'lyrics'; project: SeparationProject};

const TABS: Array<{name: TabName; label: string}> = [
  {name: 'home', label: 'Home'},
  {name: 'projects', label: 'Projects'},
  {name: 'models', label: 'Models'},
  {name: 'settings', label: 'Settings'},
];

function AppShell() {
  const insets = useSafeAreaInsets();
  const dark = useColorScheme() === 'dark';
  const palette = dark ? colors.dark : colors.light;
  const [tab, setTab] = useState<TabName>('home');
  const [route, setRoute] = useState<Route>({name: 'tabs'});

  const openPreview = useCallback((media: ImportedMedia) => {
    setRoute({name: 'preview', media});
  }, []);

  const showTab = useCallback((name: TabName) => {
    setTab(name);
    setRoute({name: 'tabs'});
  }, []);

  const goBack = useCallback(() => {
    if (route.name === 'setup') {
      setRoute({name: 'preview', media: route.media});
      return true;
    }
    if (route.name === 'preview') {
      setRoute({name: 'tabs'});
      return true;
    }
    if (route.name === 'lyrics') {
      setRoute({name: 'result', project: route.project});
      return true;
    }
    if (route.name === 'studio') {
      setRoute({name: 'result', project: route.project});
      return true;
    }
    if (route.name === 'result') {
      showTab('projects');
      return true;
    }
    return false;
  }, [route, showTab]);

  useEffect(() => {
    initializeAds().catch(() => {
      // Ads and consent must never block local app features.
    });
    startAutomaticModelInstall().catch(() => {
      // Manual resume and recovery remain available from the Models tab.
    });
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      goBack,
    );
    return () => subscription.remove();
  }, [goBack]);

  useEffect(() => {
    let recoveryChecked = false;
    const offerRecovery = () => {
      if (recoveryChecked) return;
      recoveryChecked = true;
      getRecoverableJob()
        .then(job => {
          if (!job) return;
          Alert.alert(
            'Restart interrupted separation?',
            `${job.displayName} stopped before a complete project was committed. Restarting begins safely from the original file; incomplete temporary stems are discarded.`,
            [
              {text: 'Not now', style: 'cancel'},
              {
                text: 'Discard job',
                style: 'destructive',
                onPress: () => {
                  discardRecoverableJob().catch(() => {
                    Alert.alert('Could not discard job', 'Reopen the app and try again.');
                  });
                },
              },
              {
                text: 'Restart',
                onPress: () => {
                  discardRecoverableJob()
                    .then(() => setRoute({
                      name: 'processing',
                      media: {uri: job.sourceUri, name: job.displayName, mimeType: null},
                      mode: job.mode,
                    }))
                    .catch(() => {
                      Alert.alert('Could not restart job', 'The saved source may no longer be available. Import it again from Home.');
                    });
                },
              },
            ],
          );
        })
        .catch(() => {
          // A damaged recovery record must not block a fresh import.
        });
    };
    const checkForSharedMedia = (checkRecovery = false) => {
      consumeSharedMedia()
        .then(shared => {
          if (shared) {
            openPreview(shared);
          } else if (checkRecovery) {
            offerRecovery();
          }
        })
        .catch(() => {
          // The launcher flow remains usable if an invalid share intent arrives.
        });
    };
    checkForSharedMedia(true);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        checkForSharedMedia();
      }
    });
    return () => subscription.remove();
  }, [openPreview]);

  const renderTab = () => {
    switch (tab) {
      case 'projects':
        return (
          <ProjectsScreen
            palette={palette}
            onImport={openPreview}
            onOpen={project => setRoute({name: 'result', project})}
          />
        );
      case 'models':
        return <ModelsScreen palette={palette} />;
      case 'settings':
        return <SettingsScreen palette={palette} />;
      default:
        return <HomeScreen palette={palette} onImport={openPreview} />;
    }
  };

  const renderRoute = () => {
    if (route.name === 'preview') {
      return (
        <ImportPreviewScreen
          media={route.media}
          palette={palette}
          onBack={goBack}
          onContinue={media => setRoute({name: 'setup', media})}
        />
      );
    }
    if (route.name === 'setup') {
      return (
        <SeparationSetupScreen
          media={route.media}
          palette={palette}
          onBack={goBack}
          onOpenModels={() => showTab('models')}
          onStart={mode => setRoute({name: 'processing', media: route.media, mode})}
        />
      );
    }
    if (route.name === 'processing') {
      return (
        <ProcessingScreen
          media={route.media}
          mode={route.mode}
          palette={palette}
          onCancel={() => setRoute({name: 'setup', media: route.media})}
          onComplete={project => {
            showInterstitialAtNaturalBreak(`processing:${project.id}`)
              .catch(() => false)
              .finally(() => setRoute({name: 'result', project}));
          }}
        />
      );
    }
    if (route.name === 'result') {
      return (
        <ResultScreen
          project={route.project}
          palette={palette}
          onDone={() => showTab('projects')}
          onOpenLyrics={() => setRoute({name: 'lyrics', project: route.project})}
          onOpenStudio={() => setRoute({name: 'studio', project: route.project})}
        />
      );
    }
    if (route.name === 'lyrics') {
      return (
        <LyricsEditorScreen
          project={route.project}
          palette={palette}
          onBack={goBack}
          onOpenModels={() => showTab('models')}
        />
      );
    }
    if (route.name === 'studio') {
      return (
        <StemStudioScreen
          project={route.project}
          palette={palette}
          onBack={goBack}
        />
      );
    }
    return renderTab();
  };

  const showTabs = route.name === 'tabs';

  return (
    <View
      style={[
        styles.app,
        {
          backgroundColor: palette.background,
          paddingTop: insets.top,
        },
      ]}>
      <StatusBar
        barStyle={dark ? 'light-content' : 'dark-content'}
        backgroundColor={palette.background}
      />
      <View style={styles.content}>{renderRoute()}</View>
      <SafeAreaView
        edges={['bottom']}
        style={{backgroundColor: palette.surface}}>
        <AdBanner palette={palette} />
        {showTabs ? (
          <View
            accessibilityRole="tablist"
            style={[
              styles.tabBar,
              {
                borderTopColor: palette.border,
                backgroundColor: palette.surface,
              },
            ]}>
            {TABS.map(item => {
              const selected = tab === item.name;
              return (
                <TouchableOpacity
                  key={item.name}
                  accessibilityRole="tab"
                  accessibilityState={{selected}}
                  onPress={() => showTab(item.name)}
                  style={styles.tab}>
                  <View
                    style={[
                      styles.tabMarker,
                      selected && {backgroundColor: palette.primarySoft},
                    ]}>
                    <TabIcon
                      name={item.name}
                      color={selected ? palette.primary : palette.muted}
                    />
                  </View>
                  <Text
                    style={[
                      styles.tabLabel,
                      {color: selected ? palette.primary : palette.muted},
                    ]}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}
      </SafeAreaView>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppShell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  app: {flex: 1},
  content: {flex: 1},
  tabBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    paddingTop: 8,
  },
  tab: {alignItems: 'center', flex: 1, minHeight: 52},
  tabMarker: {
    alignItems: 'center',
    borderRadius: 14,
    height: 32,
    justifyContent: 'center',
    width: 48,
  },
  tabLabel: {fontSize: 11, fontWeight: '600', marginTop: 2},
});
