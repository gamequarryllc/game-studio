// Typing, a way to unlock (ways.ts; Pro): a few plain sentences, typed out
// word for word. The sentences are the point: each says something worth
// reading at the moment more time is asked for. Proposed to the owner on
// 2026-11-30 among the ways that need nothing but the phone.

/**
 * How many sentences the next unlock asks for, given how many were already
 * earned since the recharge: 2, then 3, then 4, one more each time, until the
 * recharge starts it again. How many minutes that gives is the same whatever
 * the way (`unlockMinutes` in ways.ts).
 */
export function sentencesFor(alreadyEarned: number): number {
  return 2 + Math.max(0, Math.floor(alreadyEarned));
}

/** How many sentences "Try it" asks for, from Settings. */
export const TRY_SENTENCES = 1;

/**
 * What is typed. No apostrophes, quotes or numbers: nothing the keyboard
 * writes in more than one way. Each fits two lines on the smallest iPhone.
 */
export const SENTENCES: readonly string[] = [
  'I am picking up my phone on purpose.',
  'The battery is empty and I still want more.',
  'This could wait until tomorrow morning.',
  'I chose this limit for a good reason.',
  'Nothing on this screen needs me right now.',
  'I can put the phone down whenever I like.',
  'My time is worth more than one more scroll.',
  'There is a whole room around me to look at.',
  'I know what I am about to open, and why.',
  'A short walk would feel better than this.',
  'I will stop when these minutes are over.',
  'Most of what I wanted to see is still there later.',
];

/** That many sentences, none of them twice until every one has been used. */
export function pickSentences(count: number, random: () => number, from: readonly string[] = SENTENCES): string[] {
  const out: string[] = [];
  let left: string[] = [];
  while (out.length < count && from.length > 0) {
    if (left.length === 0) left = from.filter((s) => s !== out[out.length - 1] || from.length === 1);
    const at = Math.min(left.length - 1, Math.floor(random() * left.length));
    out.push(left[at]);
    left = left.filter((_, i) => i !== at);
  }
  return out;
}

/** A sentence as it is compared: its letters and the spaces between its words, nothing else. Capitals and full stops don't count. */
export function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Whether what was typed is the sentence, word for word. */
export function sameSentence(typed: string, wanted: string): boolean {
  return plain(typed) === plain(wanted);
}

/**
 * Whether what is typed so far is still on the way to the sentence. A space
 * at the end is not held against it, so the field does not turn red between
 * two words.
 */
export function onTheWay(typed: string, wanted: string): boolean {
  return plain(wanted).startsWith(plain(typed));
}
