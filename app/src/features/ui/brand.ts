/**
 * Tailgate's palette: a gameday programme. Cool stadium concrete underfoot, white ticket stock
 * for anything you can act on, ink for type, kickoff ultramarine for actions, and the officials'
 * colours for results: turf green when a call paid off, penalty-flag red when it didn't.
 * The scoreboard is the one dark surface.
 */
export const BRAND = {
  /** Screen background: concrete. */
  ground: '#E6E8EC',
  /** Ticket stock: posts, panels, inputs, the tab bar. */
  stock: '#FFFFFF',
  /** Rules, perforations and outlines. */
  rule: '#D2D6DE',
  /** Primary text. */
  ink: '#1A1C22',
  /** Secondary text. */
  graphite: '#5E6472',
  /** Kickoff ultramarine: the one action colour. */
  accent: '#2D2AE0',
  accentSoft: 'rgba(45, 42, 224, 0.10)',
  /** Text and icons on the accent. */
  onAccent: '#FFFFFF',
  up: '#0B8A55',
  down: '#E23B2E',
  warn: '#B45309',
  /** The scoreboard: the league table's dark panel, and its lamps. */
  board: '#15171D',
  boardRule: '#2A2E38',
  boardText: '#F2F3F5',
  boardDim: '#8B91A0',
  boardLamp: '#FFB020',
  boardUp: '#3DDC97',
  boardDown: '#FF6B5E',
} as const

/** Big Shoulders Display: condensed stadium-signage type for scores, ranks, names and titles. */
export const FONT = {
  display: 'BigShouldersDisplay_800ExtraBold',
  displayBlack: 'BigShouldersDisplay_900Black',
  displaySemi: 'BigShouldersDisplay_600SemiBold',
} as const

/** Jersey colours, picked from the wallet so each athlete keeps theirs. Dark enough for white numbers. */
export const JERSEYS = [
  '#2D2AE0',
  '#6A1FD1',
  '#C2185B',
  '#00796B',
  '#D84315',
  '#2E7D32',
  '#1565C0',
  '#8E24AA',
  '#AD1457',
  '#283593',
  '#00695C',
  '#BF360C',
] as const
