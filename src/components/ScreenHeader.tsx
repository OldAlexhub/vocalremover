import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import type {Palette} from '../types';

export function ScreenHeader({
  title,
  palette,
  onBack,
}: {
  title: string;
  palette: Palette;
  onBack: () => void;
}) {
  return (
    <View
      style={[
        styles.header,
        {backgroundColor: palette.background, borderBottomColor: palette.border},
      ]}>
      <TouchableOpacity
        accessibilityLabel="Go back"
        accessibilityRole="button"
        onPress={onBack}
        style={styles.back}>
        <Text style={[styles.backText, {color: palette.primary}]}>Back</Text>
      </TouchableOpacity>
      <Text numberOfLines={1} style={[styles.title, {color: palette.text}]}>
        {title}
      </Text>
      <View style={styles.back} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    minHeight: 52,
    paddingHorizontal: 12,
  },
  back: {justifyContent: 'center', minHeight: 44, width: 64},
  backText: {fontSize: 15, fontWeight: '700'},
  title: {flex: 1, fontSize: 17, fontWeight: '700', textAlign: 'center'},
});
