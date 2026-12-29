import { describe, expect, it } from "vitest";
import { cutText, wholeCharacters } from "@/app/lib/graphemes";

// 😀: two UTF-16 units, one character.
const GRIN = "\u{1F600}";
// 👩‍👩‍👧: eight units (three emojis joined), one grapheme.
const FAMILY = "\u{1F469}\u200D\u{1F469}\u200D\u{1F467}";

describe("cutText", () => {
  it("a text within the limit stays as it is", () => {
    expect(cutText("Leer el capítulo 4", 200)).toBe("Leer el capítulo 4");
    expect(cutText(`ab${GRIN}`, 4)).toBe(`ab${GRIN}`);
    expect(cutText("", 10)).toBe("");
  });

  it("cuts by length, as slice does, when the cut falls between two characters", () => {
    expect(cutText("abcdef", 3)).toBe("abc");
    expect(cutText("ñandú y más", 5)).toBe("ñandú");
  });

  it("never leaves half an emoji: the one that doesn't fit is left out whole", () => {
    expect(cutText(`ab${GRIN}cd`, 3)).toBe("ab");
    expect(cutText(`ab${GRIN}cd`, 4)).toBe(`ab${GRIN}`);
    expect(cutText(`a${FAMILY}b`, 5)).toBe("a");
    expect(cutText(`a${FAMILY}b`, 9)).toBe(`a${FAMILY}`);
  });

  it("is never longer than the limit, and what it gives can always go in an address", () => {
    const text = `a${GRIN}${FAMILY}z${GRIN}`;
    for (let max = 0; max <= text.length; max++) {
      const cut = cutText(text, max);
      expect(cut.length).toBeLessThanOrEqual(max);
      expect(text.startsWith(cut)).toBe(true);
      expect(() => encodeURIComponent(cut)).not.toThrow();
    }
  });
});

describe("wholeCharacters", () => {
  it("drops the half of a character that a cut left behind", () => {
    expect(wholeCharacters(`ab${GRIN.slice(0, 1)}`)).toBe("ab");
    expect(wholeCharacters(`${GRIN.slice(1)}ab`)).toBe("ab");
    expect(() => encodeURIComponent(wholeCharacters(`Hola ${GRIN.slice(0, 1)} mundo`))).not.toThrow();
  });

  it("leaves every whole character where it was", () => {
    const text = `a${GRIN}b ñ ${FAMILY}\n¿Listo?`;
    expect(wholeCharacters(text)).toBe(text);
  });
});
