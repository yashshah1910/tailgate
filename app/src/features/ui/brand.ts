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
  // Both pass WCAG AA (4.5:1) as small text on white cards.
  up: '#0A7A4A',
  down: '#C8322A',
  warn: '#B45309',
  warnSoft: 'rgba(180, 83, 9, 0.10)',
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

/**
 * Jersey colours, picked per crew so crewmates never share one. Every hue is clear of the colours
 * that carry meaning (gain green, loss red, warning amber, the accent blue), and all are dark
 * enough for white numbers yet light enough to stand out on the scoreboard.
 */
export const JERSEYS = [
  '#00838F', // teal
  '#7B1FA2', // purple
  '#B0136E', // magenta
  '#0277BD', // cerulean
  '#546E7A', // slate
  '#795548', // brown
  '#5F6B12', // olive
  '#7E6B8F', // mauve
] as const
