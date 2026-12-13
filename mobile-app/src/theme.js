// Design tokens from the Stitch UI (IAF Survey & Insights)
import { Platform } from 'react-native';

export const C = {
  primary: '#00308F', // Air Force Blue
  royal: '#1D4ED8',
  navy: '#0B192C', // Deep Navy, headers
  sky: '#38BDF8',
  white: '#FFFFFF',
  card: '#F1F5F9', // Slate card
  surface: '#FFFFFF',
  primaryContainer: '#DCE1FF',
  onPrimaryContainer: '#00164E',
  secondaryContainer: '#E3F3FF',
  text: '#0B192C',
  textMuted: '#3A475C',
  outline: '#6A788F',
  outlineVariant: '#C4C5D4',
  surfaceDim: '#E7EEFF',
  // Alert red: used ONLY for accident reporting actions and critical severity
  alert: '#DC2626',
  alertDark: '#B91C1C',
  alertContainer: '#FEE2E2',
  onAlertContainer: '#7F1D1D',
  success: '#15803D',
  successContainer: '#DCFCE7',
  warning: '#B45309',
  warningContainer: '#FEF3C7',
};

// Categorical (validated: lightness band, chroma, CVD separation, contrast all PASS)
export const CAT = ['#1D4ED8', '#0891B2', '#C2410C', '#0D9488', '#7C3AED', '#B45309', '#64748B'];
// Sequential single-hue ramp (light -> dark) for magnitude / heat
export const SEQ = ['#EEF2FF', '#C7D2FE', '#93A8F8', '#4F6FE6', '#1D4ED8', '#00308F'];
// Diverging Likert ramp: amber pole - neutral gray midpoint - blue pole
export const DIV = ['#B45309', '#F2B45A', '#CBD5E1', '#7FA3F0', '#1D4ED8'];
export const SEVERITY_COLOR = { 'Minor': '#B45309', 'Moderate Injury': '#EA580C', 'Critical': '#DC2626' };
// Module accents (icons, kickers, chart highlights). Primary actions stay Air Force Blue everywhere.
export const MOD = {
  road: { color: '#00308F', bg: '#DCE1FF' },
  mental: { color: '#0F766E', bg: '#CCFBF1' },
  firing: { color: '#4D5B23', bg: '#EAEFD6' },
};
// Inadvertent-firing outcome colours: red only for serious injury / fatality (critical severity)
export const FIRING_SEVERITY_COLOR = { 'No injury': '#64748B', 'Property damage': '#B45309', 'Minor injury': '#EA580C', 'Serious injury': '#DC2626', 'Fatal': '#7F1D1D' };
export const BAND_COLOR = { positive: '#15803D', warning: '#B45309', critical: '#DC2626' };
export const TONE = {
  critical: { fg: '#B91C1C', bg: '#FEE2E2', icon: 'report', label: 'Critical' },
  warning: { fg: '#B45309', bg: '#FEF3C7', icon: 'warning-amber', label: 'Watch' },
  positive: { fg: '#15803D', bg: '#DCFCE7', icon: 'check-circle-outline', label: 'Positive' },
  info: { fg: '#1D4ED8', bg: '#E3F3FF', icon: 'insights', label: 'Insight' },
};

export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, section: 32 };
export const R = { sm: 4, md: 8, lg: 12, xl: 16, full: 999 };

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });
// Android leaves the trailing half of a positive letter spacing out of a text's measured width, so on some
// screen densities a short label that is as wide as its text loses its last letter ("Survey" drawn as "Surve").
const track = v => (Platform.OS === 'android' ? 0 : v);
export const F = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4, color: C.text },
  headline: { fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.25, color: C.text },
  headlineMd: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: C.text },
  titleLg: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: C.text },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: C.text },
  body: { fontSize: 14, lineHeight: 20, color: C.textMuted },
  bodyLg: { fontSize: 16, lineHeight: 24, color: C.text },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: track(0.3), color: C.textMuted },
  labelSm: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: track(0.4), color: C.textMuted },
  labelLg: { fontSize: 14, lineHeight: 18, fontWeight: '700', letterSpacing: track(0.2) },
  metric: { fontSize: 26, lineHeight: 30, fontWeight: '700', fontFamily: mono, letterSpacing: -0.5, color: C.text },
  mono: { fontSize: 12, lineHeight: 16, fontWeight: '600', fontFamily: mono, color: C.text },
};
