import React from 'react';
import {StyleSheet, View} from 'react-native';

import type {TabName} from '../types';

export function TabIcon({name, color}: {name: TabName; color: string}) {
  if (name === 'home') {
    return (
      <View style={styles.icon}>
        <View style={[styles.homeRoof, {borderColor: color}]} />
        <View style={[styles.homeBody, {borderColor: color}]}>
          <View style={[styles.homeDoor, {backgroundColor: color}]} />
        </View>
      </View>
    );
  }

  if (name === 'projects') {
    return (
      <View style={styles.icon}>
        <View style={[styles.folderTab, {borderColor: color}]} />
        <View style={[styles.folderBody, {borderColor: color}]} />
      </View>
    );
  }

  if (name === 'models') {
    return (
      <View style={styles.icon}>
        <View style={[styles.chip, {borderColor: color}]}>
          <View style={[styles.chipCore, {backgroundColor: color}]} />
        </View>
        <View style={[styles.pinHorizontal, styles.pinLeftTop, {backgroundColor: color}]} />
        <View style={[styles.pinHorizontal, styles.pinLeftBottom, {backgroundColor: color}]} />
        <View style={[styles.pinHorizontal, styles.pinRightTop, {backgroundColor: color}]} />
        <View style={[styles.pinHorizontal, styles.pinRightBottom, {backgroundColor: color}]} />
        <View style={[styles.pinVertical, styles.pinTopLeft, {backgroundColor: color}]} />
        <View style={[styles.pinVertical, styles.pinTopRight, {backgroundColor: color}]} />
        <View style={[styles.pinVertical, styles.pinBottomLeft, {backgroundColor: color}]} />
        <View style={[styles.pinVertical, styles.pinBottomRight, {backgroundColor: color}]} />
      </View>
    );
  }

  return (
    <View style={styles.icon}>
      <View style={[styles.sliderLine, styles.sliderLineTop, {backgroundColor: color}]} />
      <View style={[styles.sliderKnob, styles.sliderKnobTop, {backgroundColor: color}]} />
      <View style={[styles.sliderLine, styles.sliderLineMiddle, {backgroundColor: color}]} />
      <View style={[styles.sliderKnob, styles.sliderKnobMiddle, {backgroundColor: color}]} />
      <View style={[styles.sliderLine, styles.sliderLineBottom, {backgroundColor: color}]} />
      <View style={[styles.sliderKnob, styles.sliderKnobBottom, {backgroundColor: color}]} />
    </View>
  );
}

const styles = StyleSheet.create({
  icon: {height: 24, position: 'relative', width: 24},
  homeRoof: {
    borderLeftWidth: 2,
    borderTopWidth: 2,
    height: 14,
    left: 5,
    position: 'absolute',
    top: 2,
    transform: [{rotate: '45deg'}],
    width: 14,
  },
  homeBody: {
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderRightWidth: 2,
    height: 11,
    left: 5,
    position: 'absolute',
    top: 11,
    width: 14,
  },
  homeDoor: {bottom: 0, height: 7, left: 5, position: 'absolute', width: 2},
  folderTab: {
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    borderTopWidth: 2,
    height: 7,
    left: 3,
    position: 'absolute',
    top: 4,
    width: 10,
  },
  folderBody: {
    borderRadius: 4,
    borderWidth: 2,
    height: 15,
    left: 2,
    position: 'absolute',
    top: 7,
    width: 20,
  },
  chip: {
    alignItems: 'center',
    borderRadius: 4,
    borderWidth: 2,
    height: 16,
    justifyContent: 'center',
    left: 4,
    position: 'absolute',
    top: 4,
    width: 16,
  },
  chipCore: {borderRadius: 2, height: 6, width: 6},
  pinHorizontal: {height: 2, position: 'absolute', width: 3},
  pinVertical: {height: 3, position: 'absolute', width: 2},
  pinLeftTop: {left: 1, top: 7},
  pinLeftBottom: {left: 1, top: 15},
  pinRightTop: {right: 1, top: 7},
  pinRightBottom: {right: 1, top: 15},
  pinTopLeft: {left: 7, top: 1},
  pinTopRight: {left: 15, top: 1},
  pinBottomLeft: {bottom: 1, left: 7},
  pinBottomRight: {bottom: 1, left: 15},
  sliderLine: {borderRadius: 1, height: 2, left: 2, position: 'absolute', width: 20},
  sliderKnob: {borderRadius: 3, height: 6, position: 'absolute', width: 6},
  sliderLineTop: {top: 5},
  sliderLineMiddle: {top: 11},
  sliderLineBottom: {top: 17},
  sliderKnobTop: {left: 6, top: 2},
  sliderKnobMiddle: {right: 5, top: 8},
  sliderKnobBottom: {left: 10, top: 14},
});
