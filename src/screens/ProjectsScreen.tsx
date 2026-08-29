import React, {useEffect, useState} from 'react';
import {Alert, ScrollView, StyleSheet, Text, View} from 'react-native';

import {AppButton} from '../components/AppButton';
import {pickMedia} from '../native/MediaTools';
import {deleteProject, listProjects} from '../native/Separation';
import {layout} from '../theme';
import type {ImportedMedia, Palette, SeparationProject} from '../types';

export function ProjectsScreen({palette, onImport, onOpen}: {palette: Palette; onImport: (media: ImportedMedia) => void; onOpen: (project: SeparationProject) => void}) {
  const [projects, setProjects] = useState<SeparationProject[]>([]);
  const [picking, setPicking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(error => Alert.alert('Could not load projects', error instanceof Error ? error.message : 'Project storage could not be read.'))
      .finally(() => setLoading(false));
  }, []);

  const importMedia = async () => {
    setPicking(true);
    try {
      const media = await pickMedia();
      if (media) onImport(media);
    } catch (error) {
      Alert.alert('Could not import media', error instanceof Error ? error.message : 'The file picker could not open.');
    } finally {
      setPicking(false);
    }
  };

  const confirmDelete = (project: SeparationProject) => {
    Alert.alert(
      'Delete local project?',
      `This permanently removes the app-private stems, lyrics, preset, and metadata for “${project.name}”. It does not remove the original source or files already exported elsewhere.`,
      [
        {text: 'Keep project', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(project.id);
            try {
              await deleteProject(project.id);
              setProjects(current => current.filter(item => item.id !== project.id));
            } catch (error) {
              Alert.alert('Could not delete project', error instanceof Error ? error.message : 'Project deletion failed.');
            } finally {
              setDeletingId(null);
            }
          },
        },
      ],
    );
  };

  return (
    <ScrollView style={[layout.screen, {backgroundColor: palette.background}]} contentContainerStyle={layout.scrollContent}>
      <Text style={[layout.title, {color: palette.text}]}>Projects</Text>
      <Text style={[layout.subtitle, {color: palette.muted}]}>Completed local two-, four-, and six-stem jobs.</Text>

      {projects.map(project => (
        <View key={project.id} style={[layout.card, styles.project, {backgroundColor: palette.surface, borderColor: palette.border}]}>
          <Text style={[styles.projectTitle, {color: palette.text}]} numberOfLines={2}>{project.name}</Text>
          <Text style={[styles.date, {color: palette.muted}]}>{new Date(project.createdAt).toLocaleString()}</Text>
          <Text style={[styles.outputs, {color: palette.success}]}>{project.mode} · {Object.keys(project.stems ?? {}).length || 2} synchronized WAV stems</Text>
          <AppButton label="Open outputs" onPress={() => onOpen(project)} palette={palette} variant="secondary" style={styles.open} />
          <AppButton label="Delete project" loading={deletingId === project.id} disabled={deletingId !== null} onPress={() => confirmDelete(project)} palette={palette} variant="secondary" style={styles.delete} />
        </View>
      ))}

      {!loading && projects.length === 0 ? (
        <View style={[layout.card, styles.empty, {backgroundColor: palette.surface, borderColor: palette.border}]}>
          <Text style={[styles.emptyTitle, {color: palette.text}]}>No projects yet</Text>
          <Text style={[layout.body, styles.emptyText, {color: palette.muted}]}>Install the Essential model, import a file, and finish a real separation job.</Text>
        </View>
      ) : null}
      <AppButton label="Import a file" loading={picking} onPress={importMedia} palette={palette} variant="secondary" style={styles.button} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  project: {marginTop: 14},
  projectTitle: {fontSize: 18, fontWeight: '800'},
  date: {fontSize: 12, marginTop: 6},
  outputs: {fontSize: 13, fontWeight: '700', marginTop: 12},
  open: {marginTop: 16},
  delete: {marginTop: 10},
  empty: {alignItems: 'center', marginTop: 36, paddingVertical: 34},
  emptyTitle: {fontSize: 20, fontWeight: '800'},
  emptyText: {marginTop: 8, maxWidth: 330, textAlign: 'center'},
  button: {marginTop: 22},
});
