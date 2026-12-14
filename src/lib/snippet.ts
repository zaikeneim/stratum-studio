/** Splits an FTS snippet (matches wrapped in U+0002 … U+0003) into plain and highlighted parts. */
export function snippetParts(snippet: string): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = [];
  for (const [i, chunk] of snippet.split(/[\u0002\u0003]/).entries()) {
    if (chunk) parts.push({ text: chunk, match: i % 2 === 1 });
  }
  return parts;
}
