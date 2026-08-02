import {StyleSheet} from 'react-native';

export const colors = {
  light: {
    background: '#F5F6FA',
    surface: '#FFFFFF',
    surfaceRaised: '#F0F2F7',
    text: '#15171C',
    muted: '#616977',
    border: '#DCE0E8',
    primary: '#5B4AE8',
    primarySoft: '#EAE7FF',
    success: '#18845B',
    warning: '#A45A00',
    danger: '#B42318',
  },
  dark: {
    background: '#101116',
    surface: '#191B22',
    surfaceRaised: '#242731',
    text: '#F4F5F8',
    muted: '#A6ADBA',
    border: '#303440',
    primary: '#A89EFF',
    primarySoft: '#302B59',
    success: '#66D5A8',
    warning: '#F6B95B',
    danger: '#FF8A80',
  },
};

export const layout = StyleSheet.create({
  screen: {flex: 1},
  scrollContent: {padding: 20, paddingBottom: 40},
  title: {fontSize: 30, fontWeight: '800', letterSpacing: -0.7},
  subtitle: {fontSize: 16, lineHeight: 23, marginTop: 7},
  sectionTitle: {fontSize: 18, fontWeight: '700', marginBottom: 12},
  card: {borderRadius: 18, borderWidth: 1, padding: 18},
  label: {fontSize: 12, fontWeight: '700', letterSpacing: 0.7},
  body: {fontSize: 15, lineHeight: 22},
});
