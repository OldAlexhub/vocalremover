import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  ViewStyle,
} from 'react-native';

import type {Palette} from '../types';

type Props = {
  label: string;
  onPress: () => void;
  palette: Palette;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
};

export function AppButton({
  label,
  onPress,
  palette,
  variant = 'primary',
  disabled = false,
  loading = false,
  style,
}: Props) {
  const primary = variant === 'primary';
  const danger = variant === 'danger';
  const backgroundColor = primary
    ? palette.primary
    : danger
      ? palette.danger
      : palette.surfaceRaised;
  const color = primary || danger ? '#FFFFFF' : palette.text;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{disabled: disabled || loading, busy: loading}}
      activeOpacity={0.78}
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        styles.button,
        {backgroundColor},
        disabled && styles.disabled,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <Text style={[styles.label, {color}]}>{label}</Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: 14,
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: 18,
  },
  disabled: {opacity: 0.45},
  label: {fontSize: 16, fontWeight: '700'},
});
