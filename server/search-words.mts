/**
 * A saved title as plain search words: each word is quoted, so `-force` or `or` in a title is a
 * word to match, not a web-search operator. Explicit searches keep the operators.
 */
export function plainWords(text: string): string {
  return (text.match(/[\p{L}\p{N}_]+/gu) ?? []).map((word) => `"${word}"`).join(' ');
}
