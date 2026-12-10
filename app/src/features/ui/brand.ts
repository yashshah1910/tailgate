/**
 * Tailgate's palette: a stadium at night. Navy stands, maize scoreboard lights,
 * turf green for gains and a hot coral for losses.
 */
export const BRAND = {
  /** Screen background. */
  night: '#0A0F1E',
  /** Raised surfaces: panels, inputs, the tab bar. */
  card: '#121A2D',
  /** Hairlines and outlines. */
  border: '#1F2942',
  /** Primary text. */
  chalk: '#EEF1F7',
  /** Secondary text. */
  muted: '#8A93AB',
  /** The accent: scoreboard maize. */
  accent: '#FFC93C',
  accentSoft: 'rgba(255, 201, 60, 0.14)',
  up: '#2BD98B',
  down: '#FF5C7A',
  warn: '#FF9F43',
} as const

/** Big Shoulders Display: condensed, stadium-signage numerals for scores, ranks and titles. */
export const FONT = {
  display: 'BigShouldersDisplay_800ExtraBold',
  displayBlack: 'BigShouldersDisplay_900Black',
  displaySemi: 'BigShouldersDisplay_600SemiBold',
} as const

/** Jersey colours for athlete avatars, picked from the wallet so each athlete keeps theirs. */
export const JERSEYS = [
  '#3B5BDB',
  '#7048E8',
  '#C2255C',
  '#0B7285',
  '#E8590C',
  '#2B8A3E',
  '#1971C2',
  '#AE3EC9',
  '#A61E4D',
  '#5F3DC4',
  '#087F5B',
  '#D9480F',
] as const
