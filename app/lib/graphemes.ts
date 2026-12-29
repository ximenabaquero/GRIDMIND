// Grapheme helpers: a "grapheme" is one user-perceived character, which can
// span several code points (🏋️‍♀️ is 5, 🇨🇴 is 2). String length and
// `maxLength` count UTF-16 units and cut such emojis in half.

let segmenter: Intl.Segmenter | null | undefined;

function getSegmenter(): Intl.Segmenter | null {
  if (segmenter === undefined) {
    segmenter =
      typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
        : null;
  }
  return segmenter;
}

let fallbackPattern: RegExp | null | undefined;

/** Approximate grapheme pattern for engines without `Intl.Segmenter`: keeps
 *  flags (regional indicator pairs), keycaps, skin tones, variation selectors,
 *  tag sequences and ZWJ sequences together. Built lazily, since an engine
 *  without these Unicode property escapes would throw on it. */
function getFallbackPattern(): RegExp | null {
  if (fallbackPattern === undefined) {
    try {
      const unit = String.raw`\P{M}(?:\p{M}|\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}])*`;
      fallbackPattern = new RegExp(
        String.raw`\p{Regional_Indicator}{2}|${unit}(?:\u200D${unit})*|\p{M}+`,
        "gu"
      );
    } catch {
      fallbackPattern = null;
    }
  }
  return fallbackPattern;
}

/** Splits text into graphemes. */
export function splitGraphemes(text: string): string[] {
  const seg = getSegmenter();
  if (seg) return Array.from(seg.segment(text), (s) => s.segment);
  const pattern = getFallbackPattern();
  if (pattern) return text.match(pattern) ?? [];
  return Array.from(text); // last resort: code points
}

/** `text` without the halves of characters a cut by length may have left in it. Half a
 *  surrogate pair is no character: it can't go in an address (encodeURIComponent throws)
 *  and shows as a broken box. */
export function wholeCharacters(text: string): string {
  // With the `u` flag a pair is one code point, so only the loose halves are surrogates.
  return text.replace(/\p{Cs}/gu, "");
}

/** `text` in `max` UTF-16 units at most (what `String.length` and an input's `maxLength`
 *  count), cut between two graphemes: no emoji is left in half, as `slice` would leave it. */
export function cutText(text: string, max: number): string {
  const whole = wholeCharacters(text);
  if (whole.length <= max) return whole;
  let end = 0;
  for (const grapheme of splitGraphemes(whole)) {
    if (end + grapheme.length > max) break;
    end += grapheme.length;
  }
  return whole.slice(0, end);
}

/** True when `text` is exactly one visible grapheme (an emoji, a letter…). */
export function isSingleGrapheme(text: string): boolean {
  const graphemes = splitGraphemes(text);
  return graphemes.length === 1 && graphemes[0].trim() !== "";
}

/** Picks the grapheme to keep from an input that should hold a single one.
 *  The input starts out holding `previous`, so typing or pasting adds to it:
 *  the newest grapheme that differs from `previous` wins. Returns null when
 *  nothing visible is left (the caller keeps `previous`). */
export function pickSingleGrapheme(input: string, previous: string): string | null {
  const graphemes = splitGraphemes(input).filter((g) => g.trim() !== "");
  if (graphemes.length === 0) return null;
  const added = graphemes.filter((g) => g !== previous);
  const candidates = added.length > 0 ? added : graphemes;
  return candidates[candidates.length - 1];
}
