/**
 * Trending lists are whatever the chain is trading, names and logos included, and anyone can
 * launch a token. Tailgate drops the ones named with slurs, and never shows a logo it hasn't vetted
 * (logos can't be read here), so a demo or a feed never puts abuse on screen.
 */

// Stems found inside other text, after leetspeak is undone and separators dropped.
const STEMS = ['nigg', 'faggot', 'wetback', 'raghead', 'towelhead']
// Whole words only: as substrings they hit innocent names ("spice", "tycoon", "Kikeriki").
const WORDS = new Set([
  'fag',
  'fags',
  'kike',
  'kikes',
  'chink',
  'chinks',
  'spic',
  'spics',
  'gook',
  'gooks',
  'coon',
  'coons',
  'tranny',
  'retard',
  'retards',
  'beaner',
  'beaners',
])

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '!': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', $: 's', '7': 't' }

function unleet(text: string) {
  return text.toLowerCase().replace(/[0134579!@$]/g, (ch) => LEET[ch] ?? ch)
}

/** Whether a token name or symbol carries a slur, including spaced or leetspeak spellings. */
export function isOffensive(...texts: (string | null | undefined)[]) {
  return texts.some((text) => {
    if (!text) return false
    const plain = unleet(text)
    const squashed = plain.replace(/[^a-z]/g, '')
    if (STEMS.some((s) => squashed.includes(s))) return true
    return plain.split(/[^a-z]+/).some((w) => WORDS.has(w))
  })
}
